import type {Metadata} from "next";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {join} from "node:path";

export const metadata: Metadata = {
  title: "Product docs · ProjectKanban",
  description: "Version-controlled ProjectKanban requirements, decisions, and roadmap",
};

const documents = [
  {id: "prd", label: "Product requirements", path: "PRD.md"},
  {id: "decisions", label: "Decision log", path: "DECISIONS.md"},
  {id: "roadmap", label: "Implementation roadmap", path: "ROADMAP.md"},
].map((document) => ({
  ...document,
  content: readFileSync(join(process.cwd(), ".planning", document.path), "utf8"),
}));

const docsRevision = createHash("sha256").update(JSON.stringify(documents)).digest("hex").slice(0, 12);

export default function ProductDocs() {
  return <main className="product-docs">
    <header>
      <a href="/">← ProjectKanban</a>
      <p className="auth-eyebrow">Version-controlled product record</p>
      <h1>Product docs</h1>
      <p className="product-doc-source">Document revision <code>{docsRevision}</code></p>
      <p>These checked-in records describe approved requirements and delivery status. Documentation is not proof that a requirement is implemented or verified.</p>
      <nav aria-label="Product documents">{documents.map((document) => <a key={document.id} href={`#${document.id}`}>{document.label}</a>)}</nav>
    </header>
    {documents.map((document) => <section id={document.id} key={document.id} aria-labelledby={`${document.id}-title`}>
      <h2 id={`${document.id}-title`}>{document.label}</h2>
      <p className="product-doc-source">Source: <code>.planning/{document.path}</code></p>
      <pre>{document.content}</pre>
    </section>)}
  </main>;
}
