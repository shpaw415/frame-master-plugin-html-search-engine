import type { SearchIndex } from "../";

type _pathnameOfSearchIndex = string;

// ============================================================================
// TYPES
// ============================================================================

export interface SearchResult {
  index: SearchIndex;
  score: number;
  matchedIn: "title" | "content";
  excerpt: string;
  matches: Array<{ key: string; value: string; positions: number[] }>;
}

export interface SearchOptions {
  /** Maximum number of results to return */
  limit?: number;
  /** Minimum score threshold (0-1, lower is better match) */
  threshold?: number;
  /** Number of characters for excerpt context */
  excerptLength?: number;
  /** Enable fuzzy matching for typo tolerance */
  fuzzy?: boolean;
  /** Boost title matches vs content matches */
  titleBoost?: number;
  /** Search in specific content keys only */
  searchKeys?: string[];
  /** Progressive loading - stop early if enough good matches found */
  progressive?: boolean;
}

// ============================================================================
// CACHE
// ============================================================================

let searchIndexMap: _pathnameOfSearchIndex[] | null = null;
let searchIndexes: Map<string, SearchIndex> = new Map();
let unifiedIndex: SearchIndex[] | null = null;

async function getSearchIndexMap<
  pathnameOfSearchIndex extends _pathnameOfSearchIndex
>(): Promise<Array<pathnameOfSearchIndex>> {
  if (searchIndexMap) return searchIndexMap as Array<pathnameOfSearchIndex>;
  searchIndexMap = (await fetch("/search-map.json").then((res) =>
    res.json()
  )) as Array<pathnameOfSearchIndex>;
  return searchIndexMap as Array<pathnameOfSearchIndex>;
}

async function getSearchIndex(pathname: string): Promise<SearchIndex> {
  if (searchIndexes.has(pathname)) return searchIndexes.get(pathname)!;
  const indexes = (await fetch(pathname).then((res) =>
    res.json()
  )) as SearchIndex;
  searchIndexes.set(pathname, indexes);
  return indexes;
}

// ============================================================================
// SEARCH UTILITIES
// ============================================================================

/**
 * Calculate Levenshtein distance for fuzzy matching
 */
function levenshteinDistance(str1: string, str2: string): number {
  const len1 = str1.length;
  const len2 = str2.length;
  const matrix: number[][] = [];

  for (let i = 0; i <= len1; i++) {
    matrix[i] = [i];
  }

  for (let j = 0; j <= len2; j++) {
    matrix[0]![j] = j;
  }

  for (let i = 1; i <= len1; i++) {
    for (let j = 1; j <= len2; j++) {
      const cost = str1[i - 1] === str2[j - 1] ? 0 : 1;
      matrix[i]![j] = Math.min(
        matrix[i - 1]![j]! + 1,
        matrix[i]![j - 1]! + 1,
        matrix[i - 1]![j - 1]! + cost
      );
    }
  }

  return matrix[len1]![len2]!;
}

/**
 * Check if query matches text with optional fuzzy matching
 */
function matchesQuery(
  text: string,
  query: string,
  fuzzy: boolean = false
): { matches: boolean; score: number; positions: number[] } {
  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const positions: number[] = [];

  // Exact match
  if (lowerText.includes(lowerQuery)) {
    let index = lowerText.indexOf(lowerQuery);
    while (index !== -1) {
      positions.push(index);
      index = lowerText.indexOf(lowerQuery, index + 1);
    }
    return { matches: true, score: 0, positions };
  }

  // Fuzzy match
  if (fuzzy) {
    const words = lowerText.split(/\s+/);
    const queryWords = lowerQuery.split(/\s+/);

    for (const queryWord of queryWords) {
      for (let i = 0; i < words.length; i++) {
        const word = words[i]!;
        const distance = levenshteinDistance(word, queryWord);
        const maxLen = Math.max(word.length, queryWord.length);
        const similarity = 1 - distance / maxLen;

        if (similarity > 0.7) {
          // 70% similarity threshold
          const wordIndex = lowerText.indexOf(word);
          if (wordIndex !== -1) positions.push(wordIndex);
          return { matches: true, score: distance / maxLen, positions };
        }
      }
    }
  }

  return { matches: false, score: 1, positions: [] };
}

/**
 * Extract excerpt with context around match
 */
function extractExcerpt(
  text: string,
  query: string,
  length: number = 150
): string {
  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const index = lowerText.indexOf(lowerQuery);

  if (index === -1) {
    return text.substring(0, length) + (text.length > length ? "..." : "");
  }

  const start = Math.max(0, index - Math.floor(length / 2));
  const end = Math.min(text.length, start + length);
  const excerpt = text.substring(start, end);

  return (start > 0 ? "..." : "") + excerpt + (end < text.length ? "..." : "");
}

/**
 * Batch fetch with concurrency control
 */
async function batchFetch<T>(
  items: string[],
  fetcher: (item: string) => Promise<T>,
  batchSize: number = 10
): Promise<T[]> {
  const results: T[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const batchResults = await Promise.all(batch.map(fetcher));
    results.push(...batchResults);
  }
  return results;
}

// ============================================================================
// ENHANCED SEARCH API
// ============================================================================

/**
 * Advanced search with scoring, fuzzy matching, and ranking
 */
export async function search(
  query: string,
  options: SearchOptions = {}
): Promise<SearchResult[]> {
  const {
    limit = 10,
    threshold = 0.7,
    excerptLength = 150,
    fuzzy = true,
    titleBoost = 3,
    searchKeys,
    progressive = true,
  } = options;

  if (!query.trim()) return [];

  const pathnames = await getSearchIndexMap();
  const results: SearchResult[] = [];

  // Progressive search with batching
  const batchSize = progressive ? 10 : pathnames.length;

  for (let i = 0; i < pathnames.length; i += batchSize) {
    const batch = pathnames.slice(i, i + batchSize);
    const indexes = await Promise.all(batch.map(getSearchIndex));

    for (const index of indexes) {
      let bestScore = 1;
      let bestMatch: SearchResult["matches"][0] | null = null;
      let matchedIn: "title" | "content" = "content";

      // Search in title first (higher priority)
      const titleMatch = matchesQuery(index.title, query, fuzzy);
      if (titleMatch.matches) {
        bestScore = titleMatch.score / titleBoost; // Boost title matches
        bestMatch = {
          key: "title",
          value: index.title,
          positions: titleMatch.positions,
        };
        matchedIn = "title";
      }

      // Search in content keys
      const keysToSearch = searchKeys || Object.keys(index.content);
      for (const key of keysToSearch) {
        if (!index.content[key]) continue;

        const contentMatch = matchesQuery(index.content[key]!, query, fuzzy);
        if (contentMatch.matches && contentMatch.score < bestScore) {
          bestScore = contentMatch.score;
          bestMatch = {
            key,
            value: index.content[key]!,
            positions: contentMatch.positions,
          };
          matchedIn = "content";
        }
      }

      // Add to results if match found and meets threshold
      if (bestMatch && bestScore <= threshold) {
        results.push({
          index,
          score: bestScore,
          matchedIn,
          excerpt: extractExcerpt(bestMatch.value, query, excerptLength),
          matches: [bestMatch],
        });
      }
    }

    // Progressive search: stop early if we have enough good results
    if (progressive && results.length >= limit * 2) {
      break;
    }
  }

  // Sort by score (lower is better) and limit
  return results.sort((a, b) => a.score - b.score).slice(0, limit);
}

/**
 * Search with regex pattern (legacy support)
 */
export async function searchInAllContent(
  searchRegex: RegExp,
  onFound?: (item: SearchIndex) => void
): Promise<SearchIndex[]> {
  const pathnames = await getSearchIndexMap();

  const founded = (
    await Promise.all(
      pathnames.map((pathname) =>
        getSearchIndex(pathname).then((index) => {
          for (const key in index.content) {
            if (searchRegex.test(index.content[key] ?? "")) {
              if (onFound) onFound(index);
              return index;
            }
          }
          return null;
        })
      )
    )
  ).filter((item) => item !== null) as SearchIndex[];

  return founded;
}

/**
 * Search in specific content key with regex
 */
export async function getSearchIndexItemByKey(
  searchRegex: RegExp,
  key: string,
  onFound?: (item: SearchIndex) => void
): Promise<SearchIndex[]> {
  const searchIndexPathnames = await getSearchIndexMap();

  const founded = (
    await Promise.all(
      searchIndexPathnames.map((pathname) =>
        getSearchIndex(pathname).then((res) => {
          if (searchRegex.test(res.content[key] || "")) {
            if (onFound) onFound(res);
            return res;
          }
          return null;
        })
      )
    )
  ).filter((item) => item !== null) as SearchIndex[];

  return founded;
}

/**
 * Get all search indexes (with batching)
 */
export async function getAllSearchIndexes(): Promise<SearchIndex[]> {
  if (unifiedIndex) return unifiedIndex;

  const pathnames = await getSearchIndexMap();
  const indexes = await batchFetch(pathnames, getSearchIndex, 15);

  unifiedIndex = indexes;
  return indexes;
}

/**
 * Get specific search index by pathname
 */
export async function getSearchIndexByPathname(
  pathname: string
): Promise<SearchIndex> {
  const index = await getSearchIndex(pathname);
  return index;
}

/**
 * Clear all caches
 */
export function clearSearchIndexCache(): void {
  searchIndexes = new Map();
  searchIndexMap = null;
  unifiedIndex = null;
}

/**
 * Prefetch all search indexes for instant search
 */
export async function prefetchAllIndexes(): Promise<void> {
  await getAllSearchIndexes();
}

/**
 * Get search suggestions based on partial query
 */
export async function getSearchSuggestions(
  partialQuery: string,
  limit: number = 5
): Promise<string[]> {
  if (partialQuery.length < 2) return [];

  const indexes = await getAllSearchIndexes();
  const suggestions = new Set<string>();

  for (const index of indexes) {
    if (suggestions.size >= limit) break;

    // Extract title suggestions
    const title = index.title || "";
    if (title.toLowerCase().includes(partialQuery.toLowerCase())) {
      suggestions.add(title);
    }
  }

  return Array.from(suggestions).slice(0, limit);
}
