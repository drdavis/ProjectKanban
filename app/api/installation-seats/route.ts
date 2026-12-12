import { z } from "zod";
import { neonAuth } from "../../../lib/auth";
import { emailIsAllowed } from "../../../lib/access-policy";
import { database } from "../../../lib/db";
import { readEntitlementRoster } from "../../../lib/entitlement-roster";
import { projectInstallationSeatReport } from "../../../lib/entitlement-seat-ledger";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  try {
    // A report read must not accept invitations or reconcile the ledger.
    const { data } = await neonAuth()?.getSession() ?? {};
    const user = data?.user;
    if (!user) return new Response(null, { status: 401, headers });
    const product = z.uuid().safeParse(new URL(request.url).searchParams.get("product"));
    const allowed = process.env.AUTH_ALLOWED_EMAILS;
    if (!product.success || !emailIsAllowed(user.email, user.emailVerified === true, allowed)) {
      return new Response(null, { status: 404, headers });
    }

    // Check current account eligibility and product ownership in the roster snapshot.
    const summary = await database().$client.begin("isolation level repeatable read read only", async tx => {
      const [owner] = await tx`
        SELECT 1 FROM public.products p
        JOIN neon_auth."user" u ON u.id::text = p.owner
        WHERE p.id = ${product.data} AND p.owner = ${user.id}
          AND u."emailVerified" IS TRUE AND u.banned IS NOT TRUE
          AND lower(btrim(u.email)) = ${user.email.trim().toLowerCase()}
      `;
      if (!owner) return null;
      const report = await readEntitlementRoster({
        unsafe: (sql, parameters) => tx.unsafe(sql, parameters),
      }, "current-installation", allowed);
      const { count, exceedsFour } = projectInstallationSeatReport(report);
      return { count, exceedsFour, observedAt: report.observedAt, mode: "report-only" };
    });
    if (!summary) return new Response(null, { status: 404, headers });
    return Response.json(summary, { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
