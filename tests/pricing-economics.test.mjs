import assert from "node:assert/strict";
import {mkdtemp, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {run, validatePricingSnapshot} from "../scripts/check-pricing.mjs";

function snapshot(overrides = {}) {
  return {
    schemaVersion: 1,
    costVersion: "synthetic-v1",
    currency: "USD",
    effectiveOn: "2026-01-01",
    validThrough: "2026-12-31",
    offers: [
      {id: "synthetic-plan", kind: "plan", priceCents: 100, costCents: 45, costBasis: "synthetic fixture"},
      {id: "synthetic-pack", kind: "ai-credit-pack", priceCents: 100, costCents: 40, costBasis: "synthetic fixture"},
    ],
    ...overrides,
  };
}

test("accepts both offer kinds, inclusive dates, and exact 55% and 60% margins", () => {
  const value = snapshot();
  assert.equal(validatePricingSnapshot(value, value.effectiveOn).length, 2);
  assert.equal(validatePricingSnapshot(value, value.validThrough).length, 2);
});

test("accepts exactly 40% with a warning and rejects anything strictly below", async () => {
  const boundary = snapshot({offers: [
    {id: "boundary", kind: "plan", priceCents: 100, costCents: 60, costBasis: "synthetic fixture"},
  ]});
  assert.equal(validatePricingSnapshot(boundary, "2026-06-01")[0].inTargetBand, false);
  assert.throws(() => validatePricingSnapshot(snapshot({offers: [
    {id: "below", kind: "ai-credit-pack", priceCents: 101, costCents: 61, costBasis: "synthetic fixture"},
  ]}), "2026-06-01"), /below 40%/);

  const directory = await mkdtemp(join(tmpdir(), "pricing-check-"));
  const file = join(directory, "snapshot.json");
  await writeFile(file, JSON.stringify(boundary));
  const messages = {logs: [], warnings: []};
  await run([file, "--as-of", "2026-06-01"], {
    log: (message) => messages.logs.push(message),
    warn: (message) => messages.warnings.push(message),
  });
  assert.match(messages.warnings[0], /40\.00%.*outside/);
  assert.match(messages.logs.at(-1), /^PASS/);
});

test("warns immediately outside the inclusive target band", () => {
  for (const costCents of [46, 39]) {
    const [result] = validatePricingSnapshot(snapshot({offers: [
      {id: `outside-${costCents}`, kind: "plan", priceCents: 100, costCents, costBasis: "synthetic fixture"},
    ]}), "2026-06-01");
    assert.equal(result.inTargetBand, false);
  }
});

test("rejects future, expired, reversed, missing, and unreal dates", () => {
  assert.throws(() => validatePricingSnapshot(snapshot(), "2025-12-31"), /not effective/);
  assert.throws(() => validatePricingSnapshot(snapshot(), "2027-01-01"), /expired/);
  assert.throws(() => validatePricingSnapshot(snapshot({effectiveOn: "2026-12-31", validThrough: "2026-01-01"}), "2026-06-01"), /must not be after/);
  assert.throws(() => validatePricingSnapshot(snapshot({effectiveOn: undefined}), "2026-06-01"), /effectiveOn/);
  assert.throws(() => validatePricingSnapshot(snapshot({validThrough: "2026-02-29"}), "2026-02-01"), /real UTC date/);
  assert.throws(() => validatePricingSnapshot(snapshot(), "2026-02-29"), /--as-of/);
  assert.throws(() => validatePricingSnapshot(snapshot(), "2026-06-01\n"), /--as-of/);
});

test("rejects malformed snapshot and offer data", () => {
  const cases = [
    [null, /JSON object/],
    [snapshot({schemaVersion: 2}), /schemaVersion/],
    [snapshot({costVersion: " "}), /costVersion/],
    [snapshot({currency: "EUR"}), /USD/],
    [snapshot({offers: []}), /nonempty array/],
    [snapshot({offers: [{id: " ", kind: "plan", priceCents: 100, costCents: 40, costBasis: "x"}]}), /id must be nonblank/],
    [snapshot({offers: [{id: "same", kind: "plan", priceCents: 100, costCents: 40, costBasis: "x"}, {id: "same ", kind: "plan", priceCents: 100, costCents: 40, costBasis: "x"}]}), /unique/],
    [snapshot({offers: [{id: "x", kind: "other", priceCents: 100, costCents: 40, costBasis: "x"}]}), /kind/],
    [snapshot({offers: [{id: "x", kind: "plan", priceCents: 0, costCents: 0, costBasis: "x"}]}), /positive safe integer/],
    [snapshot({offers: [{id: "x", kind: "plan", priceCents: Number.MAX_SAFE_INTEGER + 1, costCents: 0, costBasis: "x"}]}), /safe integer/],
    [snapshot({offers: [{id: "x", kind: "plan", priceCents: 100, costCents: -1, costBasis: "x"}]}), /nonnegative safe integer/],
    [snapshot({offers: [{id: "x", kind: "plan", priceCents: 100, costCents: 1.5, costBasis: "x"}]}), /safe integer/],
    [snapshot({offers: [{id: "x", kind: "plan", priceCents: 100, costCents: 40, costBasis: " "}]}), /costBasis/],
  ];
  for (const [value, pattern] of cases) {
    assert.throws(() => validatePricingSnapshot(value, "2026-06-01"), pattern);
  }
});
