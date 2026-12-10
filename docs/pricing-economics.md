# Offline pricing economics check

The pricing economics check validates a proposed snapshot without network access or changes to live sale configuration. The approved price points are $15, $49, and $99; they are context only, not values embedded in the checker. Costs must come from an explicitly versioned snapshot and are not specified here.

Run it with:

```sh
npm run check:pricing -- SNAPSHOT.json [--as-of YYYY-MM-DD]
```

When `--as-of` is omitted, the checker uses the current UTC date. A snapshot is valid on both `effectiveOn` and `validThrough`. The command fails for a missing, unreadable, malformed, not-yet-effective, or expired snapshot, or when any offer has a margin strictly below 40%. It warns when a valid margin falls outside the inclusive 55–60% target band. A successful check exits zero even when it emits warnings.

The JSON schema is version 1. It requires a nonempty `costVersion`, `currency` equal to `USD`, real UTC dates in `YYYY-MM-DD` form, and a nonempty `offers` array. Each offer needs a unique nonblank `id`, a `kind` of `plan` or `ai-credit-pack`, a positive safe-integer `priceCents`, a nonnegative safe-integer `costCents`, and a nonblank `costBasis`.

For both offer kinds, margin is `(priceCents - costCents) / priceCents`. Threshold decisions use exact integer comparisons; percentages are rounded only for terminal display.
