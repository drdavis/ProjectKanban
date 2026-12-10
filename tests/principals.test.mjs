import assert from "node:assert/strict";
import {test} from "node:test";
import {agentPrincipal, humanPrincipal, humanSeatIdentity, servicePrincipal} from "../lib/principals.ts";

test("constructors assign credential-derived kinds and stable subjects", () => {
  const human = humanPrincipal("neon-user-1", true);
  const agent = agentPrincipal({productId: "product-1", tokenId: "token-1", legacyAuditSubject: "owner-1", label: "Planner"});
  const service = servicePrincipal({provider: "github", integrationId: "example/app", productId: "product-1"});

  assert.deepEqual(human, {kind: "human", provider: "neon-auth", subject: "neon-user-1", emailVerified: true, auditLabel: "neon-user-1"});
  assert.equal(agent.kind, "agent");
  assert.equal(agent.subject, "token-1");
  assert.equal(agent.productId, "product-1");
  assert.equal(agent.auditLabel, "MCP · Planner · token-1");
  assert.equal(service.kind, "service");
  assert.equal(service.subject, "example/app");
  assert.equal(service.productId, "product-1");
  assert.equal(service.auditLabel, "github");
});

test("agent subjects are independent of labels and legacy audit labels retain the owner fallback", () => {
  const first = agentPrincipal({productId: "product-1", tokenId: "token-1", legacyAuditSubject: "owner-1", label: "One"});
  const renamed = agentPrincipal({productId: "product-1", tokenId: "token-1", legacyAuditSubject: "owner-1", label: "Two"});
  const legacy = agentPrincipal({productId: "product-1", legacyAuditSubject: "owner-1"});

  assert.equal(first.subject, renamed.subject);
  assert.notEqual(first.auditLabel, renamed.auditLabel);
  assert.equal(legacy.subject, null);
  assert.equal(legacy.auditLabel, "MCP · Agent · owner-1");
});

test("only verified Neon Auth humans produce seat identities", () => {
  const human = humanPrincipal("owner-1", true);
  const agent = agentPrincipal({productId: "product-1", legacyAuditSubject: "owner-1", label: "Owner"});
  const service = servicePrincipal({provider: "vercel", integrationId: "team/project", productId: "product-1"});

  assert.deepEqual(humanSeatIdentity(human), {provider: "neon-auth", subject: "owner-1"});
  assert.equal(humanSeatIdentity(humanPrincipal("owner-1", false)), null);
  assert.equal(humanSeatIdentity(agent), null);
  assert.equal(humanSeatIdentity(service), null);
  assert.equal(humanSeatIdentity(null), null);
  assert.equal(humanSeatIdentity(undefined), null);
});

test("a verified human seat is stable across sessions and does not derive from audit text", () => {
  const subject = "MCP · Agent · historical-subject";
  const firstSession = humanPrincipal(subject, true);
  const nextSession = humanPrincipal(subject, true);

  assert.deepEqual(humanSeatIdentity(firstSession), {provider: "neon-auth", subject});
  assert.deepEqual(humanSeatIdentity(nextSession), humanSeatIdentity(firstSession));
});
