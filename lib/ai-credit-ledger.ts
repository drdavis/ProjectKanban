import {isDeepStrictEqual} from "node:util";
import {and, eq, sql} from "drizzle-orm";
import type {database} from "./db";
import {aiCreditAccounts, aiCreditDebits} from "./ai-credit-ledger-schema.ts";
import {
  AiCreditMeter, creditIdentifier, normalizeCreditUsage, verifyCreditRetry,
  type CreditDebit, type CreditPricing, type CreditUsage,
} from "./ai-credit-meter.ts";

type Database = ReturnType<typeof database>;

function validateAccount(account: string): string {
  if (creditIdentifier(account) !== account) throw new Error("Invalid AI credit account");
  return account;
}

function receipt(row: typeof aiCreditDebits.$inferSelect): CreditDebit {
  const {accountId, sequence, ...debit} = row;
  Object.freeze(debit.rate);
  return Object.freeze(debit);
}

/** The caller resolves the account from trusted authorization and supplies server-side pricing. */
export async function debitAiCredits(
  db: Database,
  account: string,
  usage: CreditUsage,
  pricing: CreditPricing,
  creditsPerPack: number,
  date: string,
): Promise<CreditDebit> {
  const accountId = validateAccount(account);
  const request = normalizeCreditUsage(usage);
  const snapshot = structuredClone(pricing);
  return db.transaction(async tx => {
    // Serialize all spend for this account before looking up the operation or its rate.
    const [locked] = await tx.select().from(aiCreditAccounts)
      .where(eq(aiCreditAccounts.accountId, accountId)).for("update");
    if (!locked) throw new Error("Unknown AI credit account");
    const [prior] = await tx.select().from(aiCreditDebits).where(and(
      eq(aiCreditDebits.accountId, accountId),
      eq(aiCreditDebits.operationId, request.operationId),
    ));
    if (prior) return verifyCreditRetry(request, receipt(prior));

    const debit = new AiCreditMeter(locked.balance).debit(request, snapshot, creditsPerPack, date);
    const [existing] = await tx.select({rate: aiCreditDebits.rate}).from(aiCreditDebits).where(and(
      eq(aiCreditDebits.accountId, accountId),
      eq(aiCreditDebits.offerId, debit.offerId),
      sql`${aiCreditDebits.rate}->>'costVersion' = ${debit.rate.costVersion}`,
    )).limit(1);
    // Postgres JSONB can reorder fields, so compare the persisted values by key.
    if (existing && !isDeepStrictEqual(existing.rate, debit.rate)) {
      throw new Error("Pack economics changed without a new cost version");
    }
    await tx.update(aiCreditAccounts).set({balance: debit.balanceAfter})
      .where(eq(aiCreditAccounts.accountId, accountId));
    await tx.insert(aiCreditDebits).values({accountId, ...debit});
    return debit;
  });
}

export async function readAiCreditLedger(db: Database, account: string) {
  const accountId = validateAccount(account);
  return db.transaction(async tx => {
    const [current] = await tx.select().from(aiCreditAccounts)
      .where(eq(aiCreditAccounts.accountId, accountId)).for("share");
    if (!current) throw new Error("Unknown AI credit account");
    const history = await tx.select().from(aiCreditDebits)
      .where(eq(aiCreditDebits.accountId, accountId)).orderBy(aiCreditDebits.sequence);
    return {balance: current.balance, history: history.map(receipt)};
  });
}
