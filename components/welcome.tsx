import { AuthShell } from "./auth-shell";

export function Welcome({children}: {children: React.ReactNode}) {
  return <AuthShell>{children}<a className="auth-preview" href="/preview">Explore the sample workspace →</a></AuthShell>;
}
