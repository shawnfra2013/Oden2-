// A build event is a notification, never permission to promote a deployment.
const kinds = { succeeded: "success", failed: "failure", canceled: "canceled" };
const uuid = /^(?:build-)?[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const commit = /^[a-f0-9]{40}$/;
const key = "threader-cloudflare-staging-build:v1";
export const stagingBuildQueue = "thread-job-pilot-build-events";
export function stagingBuildNotice(v) {
  const event = /^cf\.workersBuilds\.worker\.build\.(succeeded|failed|canceled)$/.exec(v?.type ?? "");
  if (!event || v.source?.type !== "workersBuilds.worker" || v.source.workerName !== "thread-supervised-job-pilot"
    || v.metadata?.eventSubscriptionId !== "e1f3edb0d1c4421e8dbc673008fc514a" || v.metadata.eventSchemaVersion !== 1) return null;
  const p = v.payload, g = p?.buildTriggerMetadata, outcome = kinds[event[1]];
  if (!p || !uuid.test(p.buildUuid ?? "") || p.buildOutcome !== outcome
    || !g || g.buildTriggerSource !== "push_event" || g.providerType !== "github"
    || g.providerAccountName !== "shawnfra2013" || g.repoName !== "Thread"
    || g.branch !== "staging/job-pilot-cloudflare" || g.rootDirectory !== "/cloud/job-pilot"
    || g.deployCommand !== "npx --yes wrangler@4.173.1 versions upload"
    || !commit.test(g.commitHash ?? "") || typeof p.stoppedAt !== "string") return null;
  const at = Date.parse(p.stoppedAt);
  if (!Number.isFinite(at)) return null;
  const id = p.buildUuid.replace(/^build-/, "");
  return { id, at, marker: [key, id, g.commitHash, outcome, new Date(at).toISOString()].join(":") };
}
export async function consumeStagingBuildBatch(batch, jobs, clock = Date.now) {
  if (batch.queue !== stagingBuildQueue) return;
  for (const message of batch.messages) {
    const notice = stagingBuildNotice(message.body), now = clock();
    if (!notice || notice.at > now + 30000 || notice.at < now - 1800000) { message.ack(); continue; }
    try {
      const obj = jobs.getByName("cloudflare-build-notice:" + notice.id);
      if (await obj.publishStagingBuildNotice(notice.id, notice.marker)) message.ack();
      else message.retry();
    } catch { message.retry(); }
  }
}
