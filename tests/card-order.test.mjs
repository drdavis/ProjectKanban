import assert from "node:assert/strict";
import {test} from "node:test";
import {optimisticCardMove, saveCardMove} from "../lib/card-order.ts";

const cards = [
  {id: "a", kind: "development", status: "Backlog"},
  {id: "b", kind: "development", status: "Backlog"},
  {id: "c", kind: "development", status: "Ready"},
  {id: "bug", kind: "bug", status: "Reported"},
];

test("optimistic cross-column moves render in the destination immediately", () => {
  const moved = optimisticCardMove(cards, "a", "Ready", null);
  assert.deepEqual(moved.filter((card) => card.kind === "development" && card.status === "Ready").map((card) => card.id), ["c", "a"]);
  assert.deepEqual(moved.filter((card) => card.status === "Backlog").map((card) => card.id), ["b"]);
});

test("optimistic reordering inserts before the server destination without disturbing other boards", () => {
  const moved = optimisticCardMove(cards, "b", "Ready", "c");
  assert.deepEqual(moved.filter((card) => card.kind === "development" && card.status === "Ready").map((card) => card.id), ["b", "c"]);
  assert.deepEqual(moved.filter((card) => card.kind === "bug").map((card) => card.id), ["bug"]);
  assert.deepEqual(cards.map((card) => `${card.id}:${card.status}`), ["a:Backlog", "b:Backlog", "c:Ready", "bug:Reported"]);
});

test("an unknown card leaves the original rendered order untouched", () => {
  assert.equal(optimisticCardMove(cards, "missing", "Ready", null), cards);
});

test("reordering within a column updates the displayed order", () => {
  const rendered = optimisticCardMove(cards, "b", "Backlog", "a");
  assert.deepEqual(rendered.filter(card => card.status === "Backlog").map(card => card.id), ["b", "a"]);
});

test("a confirmed move remains visible if fetching the board fails", async () => {
  const moved = optimisticCardMove(cards, "a", "Ready", null);
  let rendered = moved;
  let saved = false;
  const refreshed = await saveCardMove(
    async () => { saved = true; },
    async () => { assert.ok(saved); throw new Error("Board refresh unavailable"); },
    () => { rendered = cards; },
  );
  assert.ok(saved);
  assert.equal(refreshed, undefined);
  assert.equal(rendered, moved);
});

test("a rejected move rolls back and preserves the server error", async () => {
  let rendered = optimisticCardMove(cards, "a", "Done", null);
  const rejection = new Error("Passing test result required");
  await assert.rejects(saveCardMove(
    async () => { throw rejection; },
    async () => { assert.fail("A rejected move must not refresh"); },
    () => { rendered = cards; },
  ), rejection);
  assert.equal(rendered, cards);
});

test("a confirmed move returns the authoritative snapshot when refresh succeeds", async () => {
  const serverSnapshot = { revision: 5, cards: optimisticCardMove(cards, "a", "Ready", null) };
  const refreshed = await saveCardMove(
    async () => {},
    async () => serverSnapshot,
    () => { assert.fail("A confirmed move must not roll back"); },
  );
  assert.equal(refreshed, serverSnapshot);
});
