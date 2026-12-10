export type HumanPrincipal = {
  role: "human";
  provider: "neon-auth";
  subject: string;
  auditLabel: string;
};

export type AgentPrincipal = {
  role: "agent";
  provider: "mcp";
  subject: string;
  productId: string;
  auditLabel: string;
};

export type ServicePrincipal = {
  role: "service";
  provider: "github" | "vercel";
  subject: string;
  productId: string;
  auditLabel: string;
};

export type Principal = HumanPrincipal | AgentPrincipal | ServicePrincipal;

export function humanPrincipal(subject: string): HumanPrincipal {
  return {role: "human", provider: "neon-auth", subject, auditLabel: subject};
}

export function agentPrincipal(input: {
  productId: string;
  tokenId?: string;
  legacySubject: string;
  label?: string;
}): AgentPrincipal {
  const subject = input.tokenId ?? input.legacySubject;
  return {
    role: "agent",
    provider: "mcp",
    subject,
    productId: input.productId,
    auditLabel: "MCP · " + (input.label ?? "Agent") + " · " + subject,
  };
}

export function servicePrincipal(input: {
  provider: "github" | "vercel";
  integrationId: string;
  productId: string;
}): ServicePrincipal {
  return {
    role: "service",
    provider: input.provider,
    subject: input.integrationId,
    productId: input.productId,
    auditLabel: input.provider,
  };
}

export function humanSeatIdentity(principal: Principal | null | undefined) {
  return principal?.role === "human"
    ? {provider: principal.provider, subject: principal.subject}
    : null;
}
