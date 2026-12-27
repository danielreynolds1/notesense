import { build } from "esbuild";
import { globSync, rmSync } from "node:fs";
import manifest from "./package.json" with { type: "json" };

rmSync("dist", { recursive: true, force: true });
await build({
  entryPoints: globSync([
    "src/{main,admin,init,offline,*.worker}.ts",
    "tests/*.test.ts",
    "tests/service.ts",
    "tests/workload.ts",
    "tests/elastic.ts",
    "tests/measure.ts",
    "tests/permissions.ts",
    "tests/readers.ts",
    "tests/recovery.ts",
  ]),
  bundle: true,
  loader: { ".html": "text", ".md": "text", ".woff": "dataurl" },
  platform: "node",
  target: "node26",
  format: "esm",
  outdir: "dist",
  outbase: ".",
  sourcemap: true,
  external: [...Object.keys(manifest.dependencies), "jose", "fontkit"],
});
