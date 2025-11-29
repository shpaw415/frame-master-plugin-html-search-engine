# Frame-Master Plugin: HTML Search Engine

A powerful, static-site search plugin for **Frame-Master**. This plugin generates a search index from your HTML build outputs at build time and provides a robust client-side API for fuzzy searching, scoring, and highlighting.

## Features

- 🏗️ **Build-Time Indexing**: Automatically parses generated HTML files to create lightweight JSON search indexes.
- 🔍 **Fuzzy Search**: Client-side fuzzy matching (Levenshtein distance) to handle typos.
- 🎯 **Smart Scoring**: Prioritizes matches in titles over content.
- ✂️ **Auto-Excerpts**: Generates contextual snippets around search terms.
- ⚡ **Progressive Loading**: Batches index fetching to keep the UI responsive.
- 🚀 **Zero Config (mostly)**: Just tell it which CSS classes to index.

## Installation

```bash
bun add frame-master-plugin-html-search-engine
```

## Usage

### 1. Configure the Plugin

Add the plugin to your `frame-master.config.ts`. You need to specify which CSS classes contain the content you want to index (e.g., your article body, headers, etc.).

```typescript
// frame-master.config.ts
import searchEngine from "frame-master-plugin-html-search-engine";

export default {
  plugins: [
    searchEngine({
      // The CSS classes to extract text from
      classNameToParse: ["article-content", "doc-summary", "hero-title"],
    }),
  ],
};
```

### 2. Client-Side Search

Import the search API in your client-side code (e.g., in a React component or vanilla JS).

```typescript
import { search } from "frame-master-plugin-html-search-engine/client";

// Perform a search
const results = await search("plugin system", {
  limit: 5,
  fuzzy: true,
});

results.forEach((result) => {
  console.log(`Found in: ${result.index.title}`);
  console.log(`Score: ${result.score}`);
  console.log(`Excerpt: ${result.excerpt}`);
  console.log(`Link: ${result.index.pathname}`);
});
```

## API Reference

### `search(query, options)`

Performs a search across the generated indexes.

- **query**: `string` - The text to search for.
- **options**: `SearchOptions` (optional)
  - `limit`: Max number of results (default: `10`).
  - `threshold`: Match sensitivity 0-1 (default: `0.7`).
  - `fuzzy`: Enable typo tolerance (default: `true`).
  - `excerptLength`: Characters in the excerpt (default: `150`).
  - `titleBoost`: Multiplier for title matches (default: `3`).

### `prefetchAllIndexes()`

Preloads all search indexes into memory. Useful to call on page load or when the user focuses the search input.

```typescript
import { prefetchAllIndexes } from "frame-master-plugin-html-search-engine/client";

// Call this when the search modal opens
prefetchAllIndexes();
```

## How It Works

1.  **Build Phase**: When you run `bun frame-master build`, this plugin scans the output directory.
2.  **Extraction**: It opens every `.html` file and uses `cheerio` to scrape text from the elements matching `classNameToParse`.
3.  **Index Generation**: It creates a `.search.json` file for every page and a `search-map.json` listing all indexes.
4.  **Runtime**: The client-side library fetches `search-map.json` to know what to search, then fetches individual index files as needed (or in batches).
