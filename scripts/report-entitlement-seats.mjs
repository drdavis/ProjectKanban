import {pathToFileURL} from "node:url";
import postgres from "postgres";
import {drizzle} from "drizzle-orm/postgres-js";
import {readEntitlementRoster} from "../lib/entitlement-roster.ts";
import {projectInstallationSeatReport, reconcileInstallationSeatReport} from "../lib/entitlement-seat-ledger.ts";

function parseArgs(args) {
  const [flag, installationId, mode] = args;
  if (flag !== "--installation-id" || !installationId?.trim() || installationId.startsWith("-")
    || args.length > 3 || (mode !== undefined && mode !== "--persist")) {
    throw new Error("Usage: node scripts/report-entitlement-seats.mjs --installation-id <id> [--persist]");
  }
  return {installationId, persist: mode === "--persist"};
}

export async function run(args = process.argv.slice(2), env = process.env) {
  const {installationId, persist} = parseArgs(args);
  if (!env.DATABASE_URL) throw new Error("Set DATABASE_URL to read the installation roster.");
  const sql = postgres(env.DATABASE_URL, {
    max: 1,
    prepare: false,
    connect_timeout: 8,
    connection: {statement_timeout: 15_000},
  });
  try {
    const report = await sql.begin("read only", tx => readEntitlementRoster(tx, installationId, env.AUTH_ALLOWED_EMAILS));
    const result = persist
      ? await reconcileInstallationSeatReport(drizzle(sql, {casing: "snake_case"}), report)
      : projectInstallationSeatReport(report);
    return {count: result.count, exceedsFour: result.exceedsFour, mode: persist ? "persist" : "dry-run"};
  } catch {
    throw new Error("Seat report failed. Check access to the Neon Auth roster and, for --persist, the seat ledger migration.");
  } finally {
    await sql.end({timeout: 2});
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  run().then((result) => console.log(JSON.stringify(result))).catch((error) => {
    console.error(error instanceof Error ? error.message : "Seat report failed.");
    process.exitCode = 1;
  });
}
