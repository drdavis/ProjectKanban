# Report-only seat roster

The operator report reads application access and the verified Neon Auth roster in one Postgres statement. It counts verified, non-banned product owners, accepted editors/viewers, and verified accounts in `AUTH_ALLOWED_EMAILS`. IDs are compared as text and deduplicated across boards. Pending invitations, absent auth users, unverified users, and banned users are excluded. The query returns only provider IDs, ownership state, and a server observation timestamp; it never returns names or email addresses.

Run it manually with an explicit installation identifier:

```sh
node scripts/report-entitlement-seats.mjs --installation-id <installation-id>
```

The default is a dry run and writes nothing. Output is JSON containing only `count`, `exceedsFour`, and `mode`. To replace that installation's existing report-table snapshot, opt in with `--persist`. This command does not alter access, permissions, application data, or schema:

```sh
node scripts/report-entitlement-seats.mjs --installation-id <installation-id> --persist
```

`DATABASE_URL` is required. `AUTH_ALLOWED_EMAILS` retains its application meaning: a comma-separated bootstrap allowlist; unset or empty means no bootstrap accounts. The connection is closed after success or failure. A missing auth schema, read error, missing database configuration, or missing installation ID exits without changing report tables. Run this only against an operator-selected database; it performs no requests or API wiring.
