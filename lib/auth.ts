import { createNeonAuth } from "@neondatabase/auth/next/server";
import { acceptInvitations } from "./invitations";
import { eq } from "drizzle-orm";
import { database } from "./db";
import { products, productMembers } from "./schema";
import { emailIsAllowed } from "./access-policy";
import { humanPrincipal } from "./principals";

export function neonAuth() {
  const baseUrl = process.env.NEON_AUTH_BASE_URL;
  const secret = process.env.NEON_AUTH_COOKIE_SECRET;
  return baseUrl && secret && secret.length >= 32
    ? createNeonAuth({baseUrl, cookies: {secret}})
    : null;
}

export async function workspaceSession() {
  const {data} = await neonAuth()?.getSession() ?? {};
  const user = data?.user;
  if (!user) return {userId: null, user: null};
  const profile = {email: user.email, emailVerified: user.emailVerified === true};
  if (user.emailVerified === true) await acceptInvitations({id:user.id,email:user.email,name:user.name,emailVerified:true});
  if (emailIsAllowed(user.email, user.emailVerified === true, process.env.AUTH_ALLOWED_EMAILS)) return {userId: user.id, user: profile};
  // Existing owners and explicitly added product members retain access. A new
  // provider account cannot bootstrap its own workspace through product.create.
  const db = database();
  const [owned] = await db.select({id: products.id}).from(products).where(eq(products.owner, user.id)).limit(1);
  if (owned) return {userId: user.id, user: profile};
  const [member] = await db.select({id: productMembers.productId}).from(productMembers).where(eq(productMembers.userId, user.id)).limit(1);
  return {userId: member ? user.id : null, user: profile};
}

export async function auth() {
  const {userId, user} = await workspaceSession();
  return {userId, principal: userId ? humanPrincipal(userId, user?.emailVerified === true) : null};
}
