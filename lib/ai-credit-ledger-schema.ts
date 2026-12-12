import {sql} from "drizzle-orm";
import {bigint, check, date, index, jsonb, pgTable, primaryKey, text} from "drizzle-orm/pg-core";
import type {CreditDebit} from "./ai-credit-meter.ts";

export const aiCreditAccounts = pgTable("ai_credit_accounts", {
  accountId: text("account_id").primaryKey(),
  balance: bigint({mode: "number"}).notNull(),
}, table => [
  check("ai_credit_account_nonblank", sql`length(btrim(${table.accountId})) > 0`),
  check("ai_credit_account_balance", sql`${table.balance} between 0 and 9007199254740991`),
]);

export const aiCreditDebits = pgTable("ai_credit_debits", {
  accountId: text("account_id").notNull().references(() => aiCreditAccounts.accountId),
  operationId: text("operation_id").notNull(),
  sequence: bigint({mode: "bigint"}).generatedAlwaysAsIdentity(),
  provider: text().notNull(),
  model: text().notNull(),
  offerId: text("offer_id").notNull(),
  credits: bigint({mode: "number"}).notNull(),
  date: date({mode: "string"}).notNull(),
  rate: jsonb().$type<CreditDebit["rate"]>().notNull(),
  balanceAfter: bigint("balance_after", {mode: "number"}).notNull(),
}, table => [
  primaryKey({columns: [table.accountId, table.operationId]}),
  index("ai_credit_history").on(table.accountId, table.sequence),
  index("ai_credit_rate_version").on(table.accountId, table.offerId, sql`(${table.rate}->>'costVersion')`),
  check("ai_credit_operation_nonblank", sql`length(btrim(${table.operationId})) > 0`),
  check("ai_credit_debit_quantity", sql`${table.credits} between 1 and 9007199254740991`),
  check("ai_credit_debit_balance", sql`${table.balanceAfter} between 0 and 9007199254740991`),
  check("ai_credit_debit_rate", sql`coalesce(length(btrim(${table.rate}->>'costVersion')), 0) > 0`),
]);
