# Report-only seat roster

The operator report reads application access and the verified Neon Auth roster in one Postgres statement. It counts verified, non-banned product owners, accepted editors/viewers, and verified accounts in `AUTH_ALLOWED_EMAILS`. IDs are compared as text and deduplicated across boards. Pending invitations, absent auth users, unverified users, and banned users are excluded. The query returns only provider IDs, ownership state, and a server observation timestamp; it never returns names or email addresses.

Run it manually with an explicit installation identifier:

```sh
node scripts/report-entitlement-seats.mjs --installation-id <installation-id>
```

The default runs in a read-only transaction. Output is JSON containing only `count`, `exceedsFour`, and `mode`. After installing the seat ledger migration, use `--persist` to replace the report snapshot for the specified installation:

```sh
node scripts/report-entitlement-seats.mjs --installation-id <installation-id> --persist
```

`DATABASE_URL` is required. `AUTH_ALLOWED_EMAILS` retains its application meaning: a comma-separated bootstrap allowlist; unset or empty means no bootstrap accounts. The connection is closed after success or failure. A missing auth schema, read error, missing database configuration, or missing installation ID exits without changing report tables. Use the database from the same Neon branch as your configured Neon Auth endpoint. The command runs manually and reports totals without changing access.

[Neon Auth database schema](https://neon.com/docs/auth/authentication-flow#database-as-source-of-truth)
