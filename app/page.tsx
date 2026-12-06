import { neonAuth } from "../lib/auth";
import { NeonSignIn } from "../components/neon-sign-in";
import { connection } from "next/server";
import { Welcome } from "../components/welcome";
import { WorkspaceEntry } from "../components/workspace-entry";

export default async function Page({searchParams}: {searchParams: Promise<{token?:string;error?:string;signedOut?:string}>}) {
  await connection();
  if (!neonAuth()) {
    return <Welcome><p>Configure Neon Auth to sign in to ProjectKanban.</p></Welcome>;
  }
  const query = await searchParams;
  if (query.token) return <Welcome><h1>Set your password</h1><p>Choose a new password, then sign in to continue.</p><NeonSignIn/></Welcome>;
  if (query.error) return <Welcome><h1>Request a new setup link</h1><p>This password setup link is invalid or expired. Use Set or reset password below.</p><NeonSignIn/></Welcome>;
  return <WorkspaceEntry signedOut={Boolean(query.signedOut)}/>;
}
