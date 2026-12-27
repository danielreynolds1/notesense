import { createRoot } from "react-dom/client";
import { formatOf, prepareDocument } from "../src/importer/client";
import { DocumentPreview } from "../src/ui/pages/DocumentPreview";
import type { DocumentRevision } from "../src/model/background";
import "../src/styles.css";
type Target = { analysis: string; page: string; title: string; head: string | null };
type Review = { target: Target; groups: string[]; approval: string; expires: number };
const root = createRoot(document.getElementById("root")!);
let revision: DocumentRevision;
function encode(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary);
}
async function convert({ name, base64 }: { name: string; base64: string }) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const preview = await prepareDocument(
    { name, format: formatOf(name), bytes },
    new AbortController().signal,
  );
  revision = preview.revision;
  return {
    ...revision,
    source: { ...revision.source, bytes: base64 },
    assets: revision.assets.map((image) => ({ ...image, bytes: encode(image.bytes) })),
  };
}
function review({ target, groups, approval, expires }: Review) {
  return new Promise<boolean>((resolve) => {
    const timeout = setTimeout(() => resolve(false), Math.max(0, expires - Date.now()));
    const choose = (accept: boolean) => {
      clearTimeout(timeout);
      resolve(accept);
    };
    root.render(
      <main
        style={{ display: "flex", height: "100dvh", flexDirection: "column", padding: 16, gap: 10 }}
      >
        <header style={{ maxHeight: "35vh", overflow: "auto" }}>
          <h1 style={{ fontSize: 20, fontWeight: 650 }}>
            Review {target.analysis} · {target.title}
          </h1>
          <p>
            Page {target.page} · {target.head ? "Correct revision " + target.head : "New report"} ·{" "}
            {revision.source.name}
          </p>
          <p>
            {groups.length ? "Granted groups " + groups.join(", ") : "No groups have access yet."}
          </p>
          {revision.warnings.length ? (
            <ul aria-label="Import warnings">
              {revision.warnings.map((message, index) => (
                <li key={index}>{message}</li>
              ))}
            </ul>
          ) : (
            <p>No import warnings.</p>
          )}
          <small style={{ overflowWrap: "anywhere" }}>Approval SHA-256 {approval}</small>
        </header>
        <DocumentPreview revision={revision} />
        <footer style={{ display: "flex", justifyContent: "end", gap: 12 }}>
          <button style={{ padding: 10 }} onClick={() => choose(false)}>
            Cancel
          </button>
          <button
            style={{ background: "#553ab4", color: "white", padding: "10px 18px", borderRadius: 6 }}
            onClick={() => choose(true)}
          >
            Publish approved report
          </button>
        </footer>
      </main>,
    );
  });
}
Object.assign(window, { convert, review });
