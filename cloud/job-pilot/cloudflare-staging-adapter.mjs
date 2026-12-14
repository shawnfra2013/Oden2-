// Fixed Cloudflare transport for the staging promotion gate.
// Supply a trusted account ID and a connection scoped to the individual staging Worker.
// The caller holds the durable staging lease and reserves each approval before deploying.
import { STAGING_WORKER } from "./staging-promotion.mjs";

const UID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const STAGING_TAG = /^thread-staging-([a-f0-9]{40})$/;

export function cloudflareStagingAdapter({ accountId, request, verifyArtifact }) {
  if (!/^[a-f0-9]{32}$/.test(accountId ?? "") || typeof request !== "function"
      || typeof verifyArtifact !== "function") throw new Error("invalid_staging_connection");
  const base = "/accounts/" + accountId + "/workers/scripts/" + STAGING_WORKER;
  function assertTarget(worker, version = null) {
    if (worker !== STAGING_WORKER || (version !== null && !UID.test(version))) {
      throw new Error("invalid_staging_target");
    }
  }
  async function invoke(method, path, body) {
    const response = await request({ method, path: base + path, ...(body ? { body } : {}) });
    if (response?.success !== true || !response.result) throw new Error("cloudflare_operation_unconfirmed");
    return response.result;
  }
  async function readActive(worker) {
    assertTarget(worker);
    const result = await invoke("GET", "/deployments");
    const active = result.deployments?.[0]?.versions;
    if (!Array.isArray(active) || active.length !== 1 || active[0].percentage !== 100
        || !UID.test(active[0].version_id ?? "")) throw new Error("staging_active_version_ambiguous");
    return active[0].version_id;
  }
  async function readVersion(worker, version) {
    assertTarget(worker, version);
    const result = await invoke("GET", "/versions/" + version);
    const commit = STAGING_TAG.exec(result.annotations?.["workers/tag"] ?? "")?.[1] ?? null;
    return { worker, version, commit, verified: result.id === version && commit !== null
      && await verifyArtifact({ worker, version, commit }) === true };
  }
  async function deployOnce(worker, version, { expectedActive } = {}) {
    assertTarget(worker, version);
    if (!UID.test(expectedActive ?? "") || await readActive(worker) !== expectedActive) {
      throw new Error("staging_active_version_drift");
    }
    // No retry, and an API response is not evidence that the version serves.
    await invoke("POST", "/deployments", { strategy: "percentage",
      versions: [{ version_id: version, percentage: 100 }] });
  }
  return Object.freeze({ readActive, readVersion, deployOnce });
}
