import test from "node:test";
import assert from "node:assert/strict";
import { startGoogleLink, finishGoogleLink } from "./google-identity-link.mjs";
const clientId = "123-example.apps.googleusercontent.com";
const redirectUri = "https://auth.example.test/auth/google/callback";
const now = 100000, ownerSession = "owner-session";

async function fixture() {
  let record, calls = 0;
  const url = new URL(await startGoogleLink({ clientId, redirectUri, ownerSession, now,
    persist: async (p) => { record = p; return true; } }));
  const nonce = record.nonce;
  const args = { query: new URLSearchParams({ state: record.state, code: "fixture-code" }), ownerSession, now,
    consumeOnce: async (state, owner, time) => {
      if (record?.state === state && record.ownerSession === owner && record.expiresAt > time) {
        const next = record;
        record = null;
        return next;
      }
    },
    exchangeVerifiedIdentity: async () => {
      calls++;
      return { verified: true, nonce, emailVerified: true, subject: "fixture-user", email: "owner@example.test",
        providerToken: "do-not-return" };
    } };
  return { url, args, calls: () => calls, verifier: record.verifier };
}
test("asks only for identity and keeps the PKCE verifier server-side", async () => {
  const { url, verifier } = await fixture();
  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(url.searchParams.get("scope"), "openid email");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.ok(!url.href.includes(verifier));
});
test("blocks wrong session, timeout and repeat redirects before token exchange", async () => {
  const { args, calls } = await fixture();
  assert.equal(await finishGoogleLink({ ...args, ownerSession: "other" }), null);
  assert.equal(await finishGoogleLink({ ...args, now: now + 300000 }), null);
  assert.equal(calls(), 0);
  assert.deepEqual(await finishGoogleLink(args),
    { provider: "google", subject: "fixture-user", email: "owner@example.test", scope: "identity_only" });
  assert.equal(await finishGoogleLink(args), null);
  assert.equal(calls(), 1);
});
test("rejects unverified identity and insecure callback configuration", async () => {
  const { args } = await fixture();
  assert.equal(await finishGoogleLink({ ...args, exchangeVerifiedIdentity: async () => ({ verified: false }) }), null);
  await assert.rejects(startGoogleLink({ clientId, redirectUri: redirectUri.replace("https:", "http:"),
    ownerSession, now }), /google_link_unconfigured/);
});
