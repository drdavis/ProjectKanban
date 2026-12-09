import assert from "node:assert/strict";
import {test} from "node:test";
import {
  selectInitialWorkspaceProduct,
  selectRefreshedWorkspaceProduct,
  workspaceProductUrl,
} from "../lib/workspace-selection.ts";

const catalog = [
  {id: "fallback"},
  {id: "saved"},
  {id: "linked"},
  {id: "archived", archived: true},
];

test("initial selection prefers an authorized URL product over saved state and fallback", () => {
  assert.equal(selectInitialWorkspaceProduct(catalog, "linked", "saved"), "linked");
});

test("unknown and archived URL products are never restored or fetched", () => {
  assert.equal(selectInitialWorkspaceProduct(catalog, "unknown", "saved"), "saved");
  assert.equal(selectInitialWorkspaceProduct(catalog, "archived", "saved"), "saved");
});

test("initial selection falls through saved state to the normal visible catalog fallback", () => {
  assert.equal(selectInitialWorkspaceProduct(catalog, "", "saved"), "saved");
  assert.equal(selectInitialWorkspaceProduct(catalog, "", "missing"), "fallback");
  assert.equal(selectInitialWorkspaceProduct([{id: "archived", archived: true}], "archived", "archived"), "");
  assert.equal(selectInitialWorkspaceProduct([], "linked", "saved"), "");
});

test("catalog refresh preserves an explicit selection, including an archived board", () => {
  assert.equal(selectRefreshedWorkspaceProduct(catalog, "linked"), "linked");
  assert.equal(selectRefreshedWorkspaceProduct(catalog, "archived"), "archived");
  assert.equal(selectRefreshedWorkspaceProduct(catalog, "removed"), "fallback");
});

test("product URL updates preserve unrelated parameters and the fragment", () => {
  assert.equal(
    workspaceProductUrl("https://example.test/workspace?view=mine&product=old#activity", "linked"),
    "/workspace?view=mine&product=linked#activity",
  );
  assert.equal(workspaceProductUrl("https://example.test/?signedOut=1#top", "linked"), "/?signedOut=1&product=linked#top");
  assert.equal(workspaceProductUrl("https://example.test/?product=missing&view=mine#activity", ""), "/?view=mine#activity");
});
