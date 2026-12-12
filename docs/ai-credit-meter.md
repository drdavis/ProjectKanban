# Offline AI credit accounting

Create one `AiCreditMeter` per simulated account with a supplied opening credit balance. For each usage event, call `debit(usage, pricing, creditsPerPack, date)`. Supply an operation ID, provider, model, offer ID and positive whole credit count. The caller supplies the pack size and UTC accounting date. Use trusted inputs and the [versioned USD pricing snapshot](pricing-economics.md).

A new debit must pass the existing pricing checks and fit the remaining balance. The receipt records pack price, cost, cost basis, margin, target-band flag and pack size. These amounts are per pack. The exact proportional cost in cents is `credits × rate.costCents / rate.creditsPerPack`. Receipts preserve the inputs so a consumer can avoid rounding individual events. Changing pack economics or the validity window requires a new cost version.

Within a meter, retrying the same operation and usage returns the original receipt even after pricing changes or expiry. Reusing the ID with different usage fails. A rejected request leaves the balance and history intact. Read `balance` for the current balance and `history` for the ordered receipts.

## PostgreSQL ledger

Migration `0011_ai_credit_ledger.sql` creates empty account and receipt tables. A trusted caller must authorize the account, provision its opening balance, and resolve usage and pricing. The ledger has no public route. Provider cost reconciliation, account provisioning and billing integration remain future work.

For an existing account, call `debitAiCredits(db, accountId, usage, pricing, creditsPerPack, date)`. The ledger locks that account before checking its operation IDs, then uses the meter to validate and price new usage. It commits the balance change and receipt together. A retry after restart returns the original receipt with its historical balance. Conflicts and insufficient balances reject the transaction. Every writer must take the same account lock.

`readAiCreditLedger(db, accountId)` returns the current balance and receipt history in posting order. Each receipt retains its own versioned rate. The ledger API only appends receipts. The cost version binds the pack economics within one account.

For rollback, stop ledger writers and revert the caller. Preserve both additive tables and migration history for reconciliation. Applying the migration and wiring live charges require separate deployment review.
