import assert from "node:assert/strict";
import {test} from "node:test";
import {optimisticCardMove} from "../lib/card-order.ts";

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
