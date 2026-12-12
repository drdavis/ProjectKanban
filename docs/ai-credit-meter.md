# Offline AI credit accounting

Create one `AiCreditMeter` per simulated account with a supplied opening credit balance. For each usage event, call `debit(usage, pricing, creditsPerPack, date)`. Supply an operation ID, provider, model, offer ID and positive whole credit count. The caller supplies the pack size and UTC accounting date. Use trusted inputs and the [versioned USD pricing snapshot](pricing-economics.md).

A new debit must pass the existing pricing checks and fit the remaining balance. The receipt records pack price, cost, cost basis, margin, target-band flag and pack size. These amounts are per pack. The exact proportional cost in cents is `credits × rate.costCents / rate.creditsPerPack`. Receipts preserve the inputs so a consumer can avoid rounding individual events. Changing pack economics or the validity window requires a new cost version.

Within a meter, retrying the same operation and usage returns the original receipt even after pricing changes or expiry. Reusing the ID with different usage fails. A rejected request leaves the balance and history intact. Read `balance` for the current balance and `history` for the ordered receipts.

This simulation keeps state in memory. Durable storage, cross-process idempotency, actual provider cost reconciliation and production billing are future integration steps.
