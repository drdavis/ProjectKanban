#!/usr/bin/env node

import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function isUtcDate(value) {
  const match = typeof value === "string" && DATE_PATTERN.exec(value);
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function requireSafeInteger(value, label, {positive = false} = {}) {
  if (!Number.isSafeInteger(value) || (positive ? value <= 0 : value < 0)) {
    throw new Error(`${label} must be a ${positive ? "positive" : "nonnegative"} safe integer`);
  }
}

export function validatePricingSnapshot(snapshot, asOf) {
  if (!isUtcDate(asOf)) throw new Error("--as-of must be a real UTC date in YYYY-MM-DD format");
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new Error("snapshot must be a JSON object");
  }
  if (snapshot.schemaVersion !== 1) throw new Error("schemaVersion must be 1");
  if (typeof snapshot.costVersion !== "string" || !snapshot.costVersion.trim()) {
    throw new Error("costVersion must be a nonempty string");
  }
  if (snapshot.currency !== "USD") throw new Error("currency must be USD");
  for (const field of ["effectiveOn", "validThrough"]) {
    if (!isUtcDate(snapshot[field])) throw new Error(`${field} must be a real UTC date in YYYY-MM-DD format`);
  }
  if (snapshot.effectiveOn > snapshot.validThrough) {
    throw new Error("effectiveOn must not be after validThrough");
  }
  if (asOf < snapshot.effectiveOn) throw new Error(`snapshot is not effective as of ${asOf}`);
  if (asOf > snapshot.validThrough) throw new Error(`snapshot expired before ${asOf}`);
  if (!Array.isArray(snapshot.offers) || snapshot.offers.length === 0) {
    throw new Error("offers must be a nonempty array");
  }

  const ids = new Set();
  const results = snapshot.offers.map((offer, index) => {
    const label = `offers[${index}]`;
    if (!offer || typeof offer !== "object" || Array.isArray(offer)) {
      throw new Error(`${label} must be an object`);
    }
    if (typeof offer.id !== "string" || !offer.id.trim()) throw new Error(`${label}.id must be nonblank`);
    if (ids.has(offer.id)) throw new Error(`offer id must be unique: ${offer.id}`);
    ids.add(offer.id);
    if (offer.kind !== "plan" && offer.kind !== "ai-credit-pack") {
      throw new Error(`${label}.kind must be plan or ai-credit-pack`);
    }
    requireSafeInteger(offer.priceCents, `${label}.priceCents`, {positive: true});
    requireSafeInteger(offer.costCents, `${label}.costCents`);
    if (typeof offer.costBasis !== "string" || !offer.costBasis.trim()) {
      throw new Error(`${label}.costBasis must be nonblank`);
    }

    const marginCents = offer.priceCents - offer.costCents;
    const exactMargin = BigInt(offer.priceCents) - BigInt(offer.costCents);
    const exactPrice = BigInt(offer.priceCents);
    if (exactMargin * 100n < exactPrice * 40n) {
      throw new Error(`${offer.id} margin is below 40%`);
    }
    const inTargetBand = exactMargin * 100n >= exactPrice * 55n
      && exactMargin * 100n <= exactPrice * 60n;
    return {id: offer.id, kind: offer.kind, marginCents, priceCents: offer.priceCents, inTargetBand};
  });

  return results;
}

function currentUtcDate() {
  return new Date().toISOString().slice(0, 10);
}

export async function run(argv, output = console) {
  const args = [...argv];
  const snapshotPath = args.shift();
  if (!snapshotPath) throw new Error("usage: npm run check:pricing -- SNAPSHOT.json [--as-of YYYY-MM-DD]");
  let asOf = currentUtcDate();
  if (args.length) {
    if (args.length !== 2 || args[0] !== "--as-of") {
      throw new Error("usage: npm run check:pricing -- SNAPSHOT.json [--as-of YYYY-MM-DD]");
    }
    asOf = args[1];
  }

  let text;
  try {
    text = await readFile(snapshotPath, "utf8");
  } catch (error) {
    throw new Error(`cannot read snapshot ${snapshotPath}: ${error.message}`);
  }
  let snapshot;
  try {
    snapshot = JSON.parse(text);
  } catch (error) {
    throw new Error(`snapshot is not valid JSON: ${error.message}`);
  }

  const results = validatePricingSnapshot(snapshot, asOf);
  for (const result of results) {
    const percent = (result.marginCents * 100 / result.priceCents).toFixed(2);
    const message = `${result.id} (${result.kind}): ${percent}% margin`;
    if (result.inTargetBand) output.log(`OK ${message}`);
    else output.warn(`WARN ${message} is outside the 55%-60% target band`);
  }
  output.log(`PASS ${results.length} offer(s), cost version ${snapshot.costVersion}, as of ${asOf}`);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  run(process.argv.slice(2)).catch((error) => {
    console.error(`ERROR ${error.message}`);
    process.exitCode = 1;
  });
}
