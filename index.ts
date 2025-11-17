import type { FrameMasterPlugin } from "frame-master/plugin";
import { load } from "cheerio";
import { join } from "path";
import { version } from "./package.json";

export type SearchIndex = {
  id: string;
  title: string;
  pathname: string;
  prettyPathname: string;
  content: { [key: string]: string };
};

export type SearchIndexParams = {
  classNameToParse: string[];
};

const cwd = process.cwd();
const searchIndexPlugin: (params: SearchIndexParams) => FrameMasterPlugin = (
  params
) => ({
  name: "html-search-index",
  version,
  build: {
    buildConfig: {
      plugins: [
        {
          name: "html-search-index-build-plugin",
          setup(build) {
            build.onEnd(async (result) => {
              const pathsToSearchMapFile = await Promise.all(
                result.outputs
                  .filter((output) => output.path.endsWith(".html"))
                  .map(async (output) => {
                    const htmlContent = await output.text();
                    const { title, ...extracted } = extractTextFromHTML(
                      htmlContent,
                      params.classNameToParse
                    );
                    const relativePathToWriteTo = output.path
                      .replace(".html", ".search.json")
                      .split(build.config.outdir!)
                      .at(-1)!;

                    const pathname = output.path
                      .split(build.config.outdir!)
                      .at(-1)!;
                    return {
                      id: relativePathToWriteTo,
                      title: title || relativePathToWriteTo,
                      pathname,
                      prettyPathname:
                        pathname.split("/").slice(0, -1).join("/") || "/",
                      content: extracted,
                    };
                  })
              )
                .then((docs) =>
                  Promise.all(
                    docs.map(async (doc) => {
                      const path = join(
                        cwd,
                        build.config.outdir!,
                        doc.pathname.replace(/\.html$/, ".search.json")
                      );
                      await Bun.write(path, JSON.stringify(doc));
                      return path;
                    })
                  )
                )
                .catch((e) => {
                  console.error("Failed to generate search index files.", e);
                });

              let absoluteSearchMapPath = join(
                build.config.outdir!,
                "search-map.json"
              );
              if (!absoluteSearchMapPath.startsWith(cwd))
                absoluteSearchMapPath = join(cwd, absoluteSearchMapPath);

              await Bun.write(
                absoluteSearchMapPath,
                JSON.stringify(
                  pathsToSearchMapFile?.map((path) =>
                    path.split(build.config.outdir!).at(-1)
                  ) || []
                )
              );

              const asBuildArtifact: Array<Bun.BuildArtifact> =
                [...(pathsToSearchMapFile ?? []), absoluteSearchMapPath].map(
                  (path) => ({
                    path,
                    type: "application/json; charset=utf-8",
                    loader: "json" as Bun.Loader,
                    arrayBuffer: () => Bun.file(path).arrayBuffer(),
                    hash: "",
                    kind: "asset",
                    formData: async () => new FormData(),
                    bytes: async () =>
                      new Uint8Array(await Bun.file(path).arrayBuffer()),
                    sourcemap: null,
                    size: Bun.file(path).size || 0,
                    slice: (start: number, end: number) =>
                      Bun.file(path).slice(start, end),
                    stream: () => Bun.file(path).stream(),
                    text: () => Bun.file(path).text(),
                    json: async () => JSON.parse(await Bun.file(path).text()),
                  })
                ) ?? [];

              result.outputs.push(...asBuildArtifact);
            });
          },
        },
      ],
    },
  },
  serverConfig: {
    /*
    routes: {
      "/search-map.json": () => {
        return new Response(
          Bun.file(join(getBuilder()?.getConfig()?.outdir!, "search-map.json")),
          {
            headers: {
              "Content-Type": "application/json",
            },
          }
        );
      },
    },
    */
  },
});

function extractTextFromHTML<KeyIn extends Array<string>>(
  html: string,
  tagToExtract: readonly string[]
): { title?: string } & { [K in KeyIn[number]]: string } {
  const $ = load(html);

  const title = $("title").last().text()?.trim() || undefined;

  const extracted = Object.assign(
    {},
    ...tagToExtract.map((tag) => ({
      [tag]: $(`.${tag}`).text().replace(/\s+/g, " ").trim(),
    }))
  ) as { [K in KeyIn[number]]: string };

  return { title, ...extracted };
}

export default searchIndexPlugin;
