import postgres from "postgres";
import {drizzle} from "drizzle-orm/postgres-js";
import {readEntitlementRoster} from "../lib/entitlement-roster.ts";
import {projectInstallationSeatReport, reconcileInstallationSeatReport} from "../lib/entitlement-seat-ledger.ts";

function installationIdFrom(args) {
  const index = args.indexOf("--installation-id");
  const value = index < 0 ? undefined : args[index + 1];
  if (!value || value.startsWith("--")) throw new Error("Pass an explicit --installation-id <id>.");
  return value;
}

export async function run(args = process.argv.slice(2), env = process.env) {
  const installationId = installationIdFrom(args);
  const persist = args.includes("--persist");
  if (!env.DATABASE_URL) throw new Error("Set DATABASE_URL to read the installation roster.");
  const sql = postgres(env.DATABASE_URL, {max: 1, prepare: false});
  try {
    const report = await readEntitlementRoster(sql, installationId, env.AUTH_ALLOWED_EMAILS);
    const result = persist
      ? await reconcileInstallationSeatReport(drizzle(sql, {casing: "snake_case"}), report)
      : projectInstallationSeatReport(report);
    return {count: result.count, exceedsFour: result.exceedsFour, mode: persist ? "persist" : "dry-run"};
  } finally {
    await sql.end();
  }
}

if (import.meta.url === new URL(process.argv[1], "file:").href) {
  run().then((result) => console.log(JSON.stringify(result))).catch((error) => {
    console.error(error instanceof Error ? error.message : "Seat report failed.");
    process.exitCode = 1;
  });
}
