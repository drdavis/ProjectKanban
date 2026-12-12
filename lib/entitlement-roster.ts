import {allowedEmails} from "./access-policy.ts";
import {humanPrincipal} from "./principals.ts";
import type {InstallationSeatReport} from "./entitlement-seat-ledger.ts";

type QueryRow = {
  observed_at: Date | string;
  subject: string | null;
  owner: boolean | null;
};

export type RosterQueryClient = {
  query?: (sql: string, parameters: unknown[]) => Promise<{rows: QueryRow[]}>;
  unsafe?: (sql: string, parameters: string[][]) => Promise<QueryRow[]>;
};

const rosterSql = `
WITH access_ids AS (
  SELECT owner::text AS subject, true AS owner
  FROM public.products
  UNION ALL
  SELECT user_id::text AS subject, false AS owner
  FROM public.product_members
  WHERE role IN ('editor', 'viewer')
  UNION ALL
  SELECT id::text AS subject, false AS owner
  FROM neon_auth."user"
  WHERE lower(btrim(email)) = ANY($1::text[])
), eligible AS (
  SELECT auth.id::text AS subject, bool_or(access.owner) AS owner
  FROM access_ids AS access
  JOIN neon_auth."user" AS auth ON auth.id::text = access.subject
  WHERE auth."emailVerified" IS TRUE
    AND auth.banned IS NOT TRUE
  GROUP BY auth.id::text
), observation AS (
  SELECT statement_timestamp() AS observed_at
)
SELECT observation.observed_at, eligible.subject, eligible.owner
FROM observation
LEFT JOIN eligible ON true
ORDER BY eligible.subject NULLS FIRST`;

/** Reads one complete, server-timestamped access snapshot without exposing auth profile fields. */
export async function readEntitlementRoster(
  client: RosterQueryClient,
  installationId: string,
  configuredAllowedEmails: string | undefined,
): Promise<InstallationSeatReport> {
  if (!installationId.trim()) throw new Error("An installation ID is required.");
  const parameters = [[...new Set(allowedEmails(configuredAllowedEmails))]];
  let result: QueryRow[];
  if (client.query) {
    result = (await client.query(rosterSql, parameters)).rows;
  } else if (client.unsafe) {
    result = await client.unsafe(rosterSql, parameters);
  } else {
    throw new Error("A query-capable Postgres client is required.");
  }
  if (!result.length) throw new Error("The roster query returned no observation.");
  const observedAt = new Date(result[0].observed_at);
  if (!Number.isFinite(observedAt.getTime())) throw new Error("The roster query returned an invalid observation time.");
  return {
    installationId,
    observedAt,
    memberships: result.flatMap((row) => row.subject === null ? [] : [{
      principal: humanPrincipal(String(row.subject), true),
      role: row.owner ? "owner" : "viewer",
      enabled: true,
    }]),
  };
}
