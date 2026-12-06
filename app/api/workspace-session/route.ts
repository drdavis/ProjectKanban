import { workspaceSession } from "../../../lib/auth";

export async function GET() {
  // Neon can refresh or clear session cookies while resolving the current user.
  const session = await workspaceSession();
  return Response.json(session, {headers: {"Cache-Control": "private, no-store"}});
}
