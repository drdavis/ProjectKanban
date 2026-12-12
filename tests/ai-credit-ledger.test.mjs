import assert from "node:assert/strict";
import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {after, before, test} from "node:test";
import {fileURLToPath} from "node:url";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {migrate} from "drizzle-orm/pglite/migrator";
import {aiCreditAccounts} from "../lib/ai-credit-ledger-schema.ts";
import {debitAiCredits, readAiCreditLedger} from "../lib/ai-credit-ledger.ts";

const date = "2026-12-12";
const usage = {operationId: "one", offerId: "pack", provider: "fixture", model: "sample", credits: 3};
const pricing = {
  schemaVersion: 1, currency: "USD", effectiveOn: date, validThrough: date, costVersion: "v1",
  offers: [{id: "pack", kind: "ai-credit-pack", priceCents: 100, costCents: 45, costBasis: "synthetic"}],
};
const directory = await mkdtemp(join(tmpdir(), "pk-credit-ledger-"));
const dataPath = join(directory, "db");
let pg = new PGlite(dataPath);
let db = drizzle(pg, {casing: "snake_case"});
before(async () => {
  await migrate(db, {migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url))});
});
after(async () => {
  await pg.close();
  await rm(directory, {recursive: true, force: true});
});

const open = (accountId, balance) => db.insert(aiCreditAccounts).values({accountId, balance});
const debit = (account, change = {}) => debitAiCredits(db, account, {...usage, ...change}, pricing, 10, date);

test("original receipts, version checks and retry detection survive a database reopen", async () => {
  await open("durable", 12);
  const first = await debit("durable");
  const second = await debit("durable", {operationId: "two"});
  await pg.close();
  pg = new PGlite(dataPath);
  db = drizzle(pg, {casing: "snake_case"});
  const revised = structuredClone(pricing);
  revised.offers[0].costCents = 40;
  const third = {...usage, operationId: "three"};
  await assert.rejects(debitAiCredits(db, "durable", third, revised, 10, date), /cost version/);
  revised.costVersion = "v2";
  const retry = await debitAiCredits(db, "durable", usage, revised, 12, "2027-01-01");
  assert.deepEqual(retry, first);
  assert.throws(() => { retry.rate.costCents = 0; }, TypeError);
  const last = await debitAiCredits(db, "durable", third, revised, 12, date);
  assert.deepEqual(await readAiCreditLedger(db, "durable"), {balance: 3, history: [first, second, last]});
});

test("competing debits cannot overspend and simultaneous retries return one receipt", async () => {
  await open("race", 6);
  const [first, retry] = await Promise.all([debit("race"), debit("race")]);
  assert.deepEqual(first, retry);
  const results = await Promise.allSettled(["two", "three"].map(operationId => debit("race", {operationId})));
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.match(results.find(result => result.status === "rejected").reason.message, /Insufficient/);
  const {history, balance} = await readAiCreditLedger(db, "race");
  assert.equal(balance, 0);
  assert.deepEqual(history.map(row => row.balanceAfter), [3, 0]);
});

test("operations stay scoped to an existing account and reject conflicting retries", async () => {
  await assert.rejects(debit("missing"), /Unknown AI credit account/);
  await open("alpha", 3);
  await open("beta", 7);
  await assert.rejects(debit(" alpha"), /Invalid AI credit account/);
  const original = await debit("alpha");
  await assert.rejects(debit("alpha", {model: "changed"}), /conflicts/);
  const other = await debit("beta", {model: "changed"});
  assert.deepEqual(await readAiCreditLedger(db, "alpha"), {balance: 0, history: [original]});
  assert.deepEqual(await readAiCreditLedger(db, "beta"), {balance: 4, history: [other]});
});

test("an invalid price and a failed receipt insert leave no debit and permit a corrected retry", async () => {
  await open("rollback", 10);
  const bad = structuredClone(pricing);
  bad.offers[0].costCents = 61;
  await assert.rejects(debitAiCredits(db, "rollback", usage, bad, 10, date), /below 40%/);
  await pg.exec("ALTER TABLE ai_credit_debits ADD CONSTRAINT simulate_failure CHECK (account_id <> 'rollback')");
  await assert.rejects(debit("rollback"), error => error.cause?.constraint === "simulate_failure");
  await pg.exec("ALTER TABLE ai_credit_debits DROP CONSTRAINT simulate_failure");
  assert.deepEqual(await readAiCreditLedger(db, "rollback"), {balance: 10, history: []});
  assert.equal((await debit("rollback")).balanceAfter, 7);
});
