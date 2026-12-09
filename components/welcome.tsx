import { AuthShell } from "./auth-shell";

export function Welcome({children}: {children: React.ReactNode}) {
  return <AuthShell>{children}<div className="auth-links"><a href="/preview">Explore the sample workspace →</a><a href="/product-docs">Read the product docs →</a></div></AuthShell>;
}
