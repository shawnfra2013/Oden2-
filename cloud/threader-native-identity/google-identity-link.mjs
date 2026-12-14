// Google identity link only, not access to Gmail, Drive, or Cloudflare.
// The server must establish the owner session, store one-use state securely,
// and provide an OIDC adapter that verifies signature, issuer, audience and expiry.
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const statePattern = /^[A-Za-z0-9_-]{43}$/;

export async function startGoogleLink({ clientId, redirectUri, ownerSession, persist, now = Date.now() }) {
  const callback = new URL(redirectUri);
  if (!/^\d+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId ?? "")
      || callback.protocol !== "https:" || callback.username || callback.password || callback.search
      || callback.hash || callback.pathname !== "/auth/google/callback"
      || typeof ownerSession !== "string" || !ownerSession || !Number.isSafeInteger(now)) {
    throw new Error("google_link_unconfigured");
  }
  const state = random(), nonce = random(), verifier = random();
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  if (await persist({ state, nonce, verifier, clientId, redirectUri, ownerSession, expiresAt: now + 300_000 }) !== true) {
    throw new Error("google_state_not_saved");
  }
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: "code",
    scope: "openid email", state, nonce, code_challenge: challenge, code_challenge_method: "S256" }).toString();
  return url.toString();
}

export async function finishGoogleLink({ query, ownerSession, consumeOnce, exchangeVerifiedIdentity, now = Date.now() }) {
  const state = query.get("state"), code = query.get("code");
  if (!ownerSession || !Number.isSafeInteger(now) || query.has("error")
      || query.getAll("state").length !== 1 || query.getAll("code").length !== 1
      || !statePattern.test(state ?? "") || typeof code !== "string" || !code || code.length > 2048) return null;
  // The server atomically consumes state only for its original authenticated owner.
  const pending = await consumeOnce(state, ownerSession, now);
  if (!pending || pending.state !== state || pending.ownerSession !== ownerSession
      || !Number.isSafeInteger(pending.expiresAt) || pending.expiresAt <= now
      || !statePattern.test(pending.nonce ?? "") || !statePattern.test(pending.verifier ?? "")) return null;
  const identity = await exchangeVerifiedIdentity({ code, verifier: pending.verifier, nonce: pending.nonce,
    redirectUri: pending.redirectUri, clientId: pending.clientId });
  if (identity?.verified !== true || identity.nonce !== pending.nonce || identity.emailVerified !== true
      || typeof identity.subject !== "string" || !identity.subject || identity.subject.length > 255
      || typeof identity.email !== "string" || identity.email.length > 320
      || !identity.email.includes("@")) return null;
  return { provider: "google", subject: identity.subject, email: identity.email, scope: "identity_only" };
}
