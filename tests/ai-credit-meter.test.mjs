import assert from "node:assert/strict";
import {test} from "node:test";
import {AiCreditMeter} from "../lib/ai-credit-meter.ts";

const date = "2026-12-12";
const usage = {operationId: "request-1", provider: "example", model: "fixture", offerId: "pack", credits: 3};
const next = {...usage, operationId: "request-2"};

function pricing(costCents = 45, costVersion = "v1") {
  return {
    schemaVersion: 1, currency: "USD", costVersion, effectiveOn: date, validThrough: "2026-12-31",
    offers: [{id: "pack", kind: "ai-credit-pack", priceCents: 100, costCents, costBasis: "synthetic"}],
  };
}

test("retries return the original receipt even after another debit and rate expiration", () => {
  const meter = new AiCreditMeter(6);
  const receipt = meter.debit(usage, pricing(), 10, date);
  assert.equal(receipt.balanceAfter, 3);
  meter.debit(next, pricing(40, "v2"), 20, date);
  assert.equal(meter.debit(usage, pricing(40, "v2"), 20, "2027-01-01"), receipt);
  assert.equal(meter.balance, 0);
  assert.equal(meter.history.length, 2);
});

test("conflicting retries reject every changed usage dimension", () => {
  const meter = new AiCreditMeter(10);
  meter.debit(usage, pricing(), 10, date);
  for (const change of [{credits: 4}, {provider: "other"}, {model: "other"}, {offerId: "other"}]) {
    assert.throws(() => meter.debit({...usage, ...change}, pricing(), 10, date), /conflicts/);
  }
  assert.equal(meter.balance, 7);
  assert.equal(meter.history.length, 1);
});

test("rate versions and history survive caller mutations and pricing changes", () => {
  const meter = new AiCreditMeter(10);
  const snapshot = pricing();
  const first = meter.debit(usage, snapshot, 10, date);
  snapshot.offers[0].costCents = 60;
  assert.throws(() => meter.debit(next, snapshot, 10, date), /cost version/);
  assert.throws(() => meter.debit(next, pricing(), 11, date), /cost version/);
  assert.equal(meter.balance, 7);
  const second = meter.debit(next, pricing(60, "v2"), 10, date);
  assert.equal(second.rate.inTargetBand, false);
  assert.equal(first.rate.inTargetBand, true);
  assert.equal(first.rate.marginCents, 55);
  assert.equal(first.rate.costCents, 45);
  assert.throws(() => { first.rate.priceCents = 10; }, TypeError);
  assert.throws(() => { first.credits = 10; }, TypeError);
  meter.history.pop();
  assert.deepEqual(meter.history, [first, second]);
});

test("invalid economics and overdrafts leave the ID available for a corrected request", () => {
  const meter = new AiCreditMeter(3);
  const plan = pricing();
  plan.offers[0].kind = "plan";
  assert.throws(() => meter.debit(usage, plan, 10, date), /Unknown/);
  assert.throws(() => meter.debit(usage, pricing(61), 10, date), /below 40%/);
  assert.throws(() => meter.debit(usage, pricing(), 10, "2027-01-01"), /expired/);
  assert.throws(() => meter.debit({...usage, credits: 4}, pricing(), 10, date), /Insufficient/);
  assert.deepEqual(meter.history, []);
  assert.equal(meter.debit(usage, pricing(), 10, date).balanceAfter, 0);
});

test("invalid identifiers and unsafe amounts never enter the ledger", () => {
  const meter = new AiCreditMeter(3);
  assert.throws(() => meter.debit({...usage, operationId: " "}, pricing(), 10, date), /nonblank/);
  for (const value of [-1, 1.1, Number.MAX_SAFE_INTEGER + 1, NaN]) {
    assert.throws(() => new AiCreditMeter(value));
    assert.throws(() => meter.debit({...usage, credits: value}, pricing(), 10, date));
    assert.throws(() => meter.debit(usage, pricing(), value, date));
  }
  assert.throws(() => meter.debit({...usage, credits: 0}, pricing(), 10, date));
  assert.throws(() => meter.debit(usage, pricing(), 0, date));
  assert.equal(meter.balance, 3);
  assert.deepEqual(meter.history, []);
});
