import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
import {build} from "esbuild";
import {renderToStaticMarkup} from "react-dom/server";

const files = ["PRD.md", "DECISIONS.md", "ROADMAP.md"];

test("Round 10 requirements are durable and available to the product docs route", async () => {
  const contents = await Promise.all(files.map((file) => readFile(`.planning/${file}`, "utf8")));
  const record = contents.join("\n");
  for (const requirement of [
    "four active human users",
    "$15, $49, and $99",
    "55–60%",
    "40%",
    "owner counts",
    "signed entitlement",
    "offline grace",
    "Retain the current",
  ]) assert.match(record, new RegExp(requirement.replaceAll("$", "\\$"), "i"));

  const page = await readFile("app/product-docs/page.tsx", "utf8");
  for (const file of files) assert.match(page, new RegExp(file.replace(".", "\\.")));
  assert.doesNotMatch(page, /dangerouslySetInnerHTML/);
});

test("public and signed-in entry points link to Product docs", async () => {
  const [welcome, workspace] = await Promise.all([
    readFile("components/welcome.tsx", "utf8"),
    readFile("components/workspace.tsx", "utf8"),
  ]);
  assert.match(welcome, /href="\/product-docs"/);
  assert.match(workspace, /href="\/product-docs"/);
});

test("the rendered page identifies its document revision outside the document text", async () => {
  const { outputFiles } = await build({
    entryPoints: ["app/product-docs/page.tsx"],
    bundle: true,
    format: "cjs",
    platform: "node",
    jsx: "automatic",
    packages: "external",
    write: false,
  });
  const {createRequire} = await import("node:module");
  const compiled = {exports: {}};
  new Function("module", "require", outputFiles[0].text)(compiled, createRequire(import.meta.url));
  const markup = renderToStaticMarkup(compiled.exports.default());
  const header = markup.match(/<header>[\s\S]*?<\/header>/)?.[0];
  assert.ok(header, "Product docs has a header");
  assert.match(header, /Document revision <code>[0-9a-f]{12}<\/code>/);
  for (const file of files) assert.ok(markup.includes(`.planning/${file}`));
});
