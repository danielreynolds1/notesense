import { build } from "vite";
import { fileURLToPath } from "node:url";

// Keep the synthetic stored ink identical to the editor's dense workload.
export async function inkFixture() {
  const bundle = await build({
    configFile: false,
    logLevel: "error",
    build: {
      write: false,
      lib: { entry: fileURLToPath(new URL("./workload.ts", import.meta.url)), formats: ["es"] },
    },
  });
  const code = bundle[0].output.find((entry) => entry.isEntry).code;
  const { densePage } = await import(
    "data:text/javascript;base64," + Buffer.from(code).toString("base64")
  );
  return densePage().layers.flatMap((layer) =>
    layer.items.map(({ id, kind, brush, points }) => ({ id, kind, brush, points })),
  );
}
