import test from "node:test";
import assert from "node:assert/strict";
import { serviceAccess } from "./service-access.mjs";
const now = 2000, request = { provider: "cloudflare", account: "owner", resource: "staging-worker", action: "activate" };
const grant = { ...request, approvedByOwner: true, state: "active", actions: ["activate"], expiresAt: null };
const link = { ...request, state: "verified", actions: ["activate"], verifiedAt: now, expiresAt: now + 120, renewable: true };
test("standing approval survives normal renewal and a fresh credential is not returned", () => {
  const expired = serviceAccess(request, grant, { ...link, expiresAt: now }, now);
  assert.equal(expired.next, "renew_without_expanding_scope");
  const ready = serviceAccess(request, grant, { ...link, rawCredential: "dummy-do-not-return" }, now);
  assert.deepEqual(ready, { state: "ready", next: "call_scoped_provider_adapter", credential: "never_returned" });
});
test("approval and verified provider evidence cannot substitute for the other", () => {
  assert.equal(serviceAccess(request, undefined, link, now).state, "scope_not_approved");
  assert.equal(serviceAccess(request, grant, undefined, now).state, "connection_not_verified");
  assert.equal(serviceAccess(request, grant, { ...link, verifiedAt: now - 301 }, now).state, "connection_evidence_stale");
  assert.equal(serviceAccess(request, grant, { ...link, account: "other" }, now).state, "connection_not_verified");
});
test("revocation, expired owner approval and wildcard or expanded scope stop access", () => {
  assert.equal(serviceAccess(request, { ...grant, state: "revoked" }, link, now).state, "approval_revoked");
  assert.equal(serviceAccess(request, grant, { ...link, state: "revoked" }, now).state, "provider_access_revoked");
  assert.equal(serviceAccess(request, { ...grant, expiresAt: now }, link, now).state, "approval_expired");
  assert.equal(serviceAccess({ ...request, resource: "production" }, grant, link, now).state, "scope_not_approved");
  assert.equal(serviceAccess(request, { ...grant, actions: ["*"] }, link, now).state, "scope_not_approved");
  assert.equal(serviceAccess({ ...request, provider: "unknown" }, grant, link, now).state, "invalid_request");
});
