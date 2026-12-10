# Offline pricing economics check

The pricing economics check evaluates a proposed cost snapshot offline. Round 10 sets paid tier prices at $15, $49, and $99. Supply the price and cost for each offer in the snapshot.

Run it with:

```sh
npm run check:pricing -- SNAPSHOT.json [--as-of YYYY-MM-DD]
```

When `--as-of` is omitted, the checker uses the current UTC date. A snapshot is valid on both `effectiveOn` and `validThrough`. The command fails for a missing, unreadable, malformed, not-yet-effective, or expired snapshot, or when any offer has a margin strictly below 40%. It warns when a valid margin falls outside the inclusive 55–60% target band. A successful check exits zero even when it emits warnings.

The JSON schema is version 1. It requires a nonempty `costVersion`, `currency` equal to `USD`, real UTC dates in `YYYY-MM-DD` form, and a nonempty `offers` array. Each offer needs an `id` that is nonblank and unique after trimming, a `kind` of `plan` or `ai-credit-pack`, a positive safe-integer `priceCents`, a nonnegative safe-integer `costCents`, and a nonblank `costBasis`.

Use the same unit for price and cost, such as one credit pack. Include attributable model, gateway, payment, and delivery costs where applicable. Record the cost source or calculation in `costBasis`. Give materially updated costs a new `costVersion`.

For both offer kinds, margin is `(priceCents - costCents) / priceCents`. Threshold decisions use exact integer comparisons. Terminal output rounds percentages for display.
