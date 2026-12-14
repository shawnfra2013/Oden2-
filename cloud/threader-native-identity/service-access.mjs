// Policy only. Callers must load grants and connection evidence from trusted
// stores; none of these values is accepted from an unverified user request.
const providers = new Set(["google", "github", "cloudflare", "openai", "digitalocean", "oracle"]);
const id = (value) => typeof value === "string" && /^[a-zA-Z0-9._:/-]{1,180}$/.test(value);
const status = (state, next, credential = "never_returned") => ({ state, next, credential });

export function serviceAccess(request, grant, connection, now = Math.floor(Date.now() / 1000)) {
  if (!Number.isSafeInteger(now) || !providers.has(request?.provider)
      || ![request.account, request.resource, request.action].every(id)) {
    return status("invalid_request", "stop");
  }
  if (grant?.approvedByOwner !== true
      || !["active", "revoked"].includes(grant.state)
      || grant.provider !== request.provider || grant.account !== request.account
      || grant.resource !== request.resource || !Array.isArray(grant.actions)
      || !grant.actions.every(id) || !grant.actions.includes(request.action)) {
    return status("scope_not_approved", "request_owner_approval");
  }
  if (grant.state === "revoked") return status("approval_revoked", "stop");
  if (grant.expiresAt !== null && (!Number.isSafeInteger(grant.expiresAt) || grant.expiresAt <= now)) {
    return status("approval_expired", "request_owner_approval");
  }
  if (!connection || connection.provider !== grant.provider || connection.account !== grant.account
      || connection.resource !== grant.resource || !Array.isArray(connection.actions)
      || !connection.actions.every(id) || !connection.actions.includes(request.action)) {
    return status("connection_not_verified", "use_official_connection_flow");
  }
  if (connection.state === "revoked") return status("provider_access_revoked", "stop_and_notify");
  if (connection.state !== "verified" || !Number.isSafeInteger(connection.verifiedAt)
      || connection.verifiedAt > now || now - connection.verifiedAt > 300) {
    return status("connection_evidence_stale", "verify_connection");
  }
  if (!Number.isSafeInteger(connection.expiresAt) || connection.expiresAt <= now + 30) {
    return connection.renewable === true
      ? status("credential_needs_renewal", "renew_without_expanding_scope")
      : status("credential_needs_reconnect", "use_official_connection_flow");
  }
  return status("ready", "call_scoped_provider_adapter");
}
