import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {test} from "node:test";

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
