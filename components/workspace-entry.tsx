"use client";

import { useEffect, useState } from "react";
import type { workspaceSession } from "../lib/auth";
import { NeonSignIn, NeonSignOut } from "./neon-sign-in";
import { VerifyEmail } from "./verify-email";
import { Welcome } from "./welcome";
import Workspace from "./workspace";

export function WorkspaceEntry({signedOut}: {signedOut: boolean}) {
  const [session, setSession] = useState<Awaited<ReturnType<typeof workspaceSession>>>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch("/api/workspace-session", {cache: "no-store", signal: controller.signal});
      if (!response.ok) throw new Error("Session request failed");
      const data = await response.json();
      if (!controller.signal.aborted) setSession(data);
    }
    load().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);

  if (failed) return <Welcome><p role="alert">Your session could not be loaded.</p><a href="/">Try again</a></Welcome>;
  if (!session) return <Welcome><p role="status">Opening ProjectKanban…</p></Welcome>;

  const {userId, user} = session;
  if (userId) return <Workspace userId={userId} accountEmail={user?.email} account={<NeonSignOut/>}/>;
  if (user) return <Welcome>{!user.emailVerified ? <VerifyEmail email={user.email}/> : <><h1>Your account is ready</h1><p>No boards are assigned to this email yet. Ask the board owner to invite {user.email}.</p></>}<NeonSignOut/></Welcome>;
  return <Welcome><h1>Welcome back</h1>{signedOut && <p role="status">Your session ended or you signed out in another tab. Sign in to continue.</p>}<p>Sign in to your boards. New here? Open your invitation email to create an account.</p><NeonSignIn/></Welcome>;
}
