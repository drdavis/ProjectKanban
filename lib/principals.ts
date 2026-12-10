export type HumanPrincipal = {
  kind: "human";
  provider: "neon-auth";
  subject: string;
  emailVerified: boolean;
  auditLabel: string;
};

export type AgentPrincipal = {
  kind: "agent";
  provider: "mcp";
  subject: string | null;
  productId: string;
  auditLabel: string;
};

export type ServicePrincipal = {
  kind: "service";
  provider: "github" | "vercel";
  subject: string;
  productId: string;
  auditLabel: string;
};

export type Principal = HumanPrincipal | AgentPrincipal | ServicePrincipal;

export function humanPrincipal(subject: string, emailVerified: boolean): HumanPrincipal {
  return {kind: "human", provider: "neon-auth", subject, emailVerified, auditLabel: subject};
}

export function agentPrincipal(input: {
  productId: string;
  tokenId?: string;
  legacyAuditSubject: string;
  label?: string;
}): AgentPrincipal {
  const subject = input.tokenId ?? null;
  return {
    kind: "agent",
    provider: "mcp",
    subject,
    productId: input.productId,
    auditLabel: "MCP · " + (input.label ?? "Agent") + " · " + (subject ?? input.legacyAuditSubject),
  };
}

export function servicePrincipal(input: {
  provider: "github" | "vercel";
  integrationId: string;
  productId: string;
}): ServicePrincipal {
  return {
    kind: "service",
    provider: input.provider,
    subject: input.integrationId,
    productId: input.productId,
    auditLabel: input.provider,
  };
}

export function humanSeatIdentity(principal: Principal | null | undefined) {
  return principal?.kind === "human" && principal.emailVerified
    ? {provider: principal.provider, subject: principal.subject}
    : null;
}
