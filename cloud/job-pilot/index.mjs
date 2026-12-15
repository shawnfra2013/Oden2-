import { approveOwnerPlan, configuredOwnerPlan, handleOwnerPlan, ownerPlanPath } from "./owner-staging-plan.mjs";
import { consumeStagingBuildBatch } from "./staging-build-notices.mjs";
import { DurableObject } from "cloudflare:workers";
import { init, jobAction } from "./job.mjs";
import { authorizeHeldBuilder, enrollWorkflowRevision, claimBuilder, initBuilderClaims, submitBuilderCandidate, receiveConfirmerVerdict, consumeConfirmerVerdict, releaseBuilder } from "./builder-claim.mjs";
import { releaseWaiter } from "./release-wait.mjs";
import { armCodingWatch, initCodingWatch, inspectCodingWatch } from "./coding-watchdog.mjs";
import { handle } from "./route.mjs";
import { runStagingRegression, stagingRegressionPath } from "./staging-regression.mjs";
import { reportStatus, runReportAlarm, startReport } from "./report.mjs";
import { githubClient, publishOnce, handlePreflightMailbox, inspectPreflightMailboxAlarm, preflightMailboxPath, recordPreflightMailboxComment } from "./preflight-mailbox-ingress.mjs";
import { handleRuntimeIdentity, inspectOwnerPreflightAlarm, runtimeProofPath, verifyStagingRuntime } from "./staging-runtime-oidc.mjs";
import { initSnapshots, snapshotAction } from "./snapshot.mjs";

export class ThreadJob extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.storage = ctx.storage;
    this.state = ctx;
    this.settings = env;
    init(this.storage.sql);
    initBuilderClaims(this.storage.sql);
    initSnapshots(this.storage.sql);
    initCodingWatch(this.storage.sql);
    this.releaseWait = releaseWaiter();
  }

  async enrollWorkflowRevision(id, workflowSha, enrollmentRun, token) {
    const env = await configuredOwnerPlan(this.storage, this.settings, enrollmentRun, workflowSha);
    return enrollWorkflowRevision(this.storage, env, id, workflowSha, enrollmentRun, token);
  }

  async ownerPlanHasPreflight(p) {
    const ack = await this.storage.get("owner-preflight:acknowledged");
    return ack?.exact === [p.job, p.base, p.run, "1", p.version, p.workflow].join(":");
  }

  async acceptOwnerPlan(p, token) {
    return this.state.blockConcurrencyWhile(() => approveOwnerPlan(this.storage, this.settings, p, token, {
      hasAck: x => this.settings.THREAD_JOBS.getByName("staging-runtime-proof:" + x.run).ownerPlanHasPreflight(x),
    }));
  }

  async releaseBuilder(id, token, proposedRun, releaseRun) {
    return this.state.blockConcurrencyWhile(async () => {
      const env = await configuredOwnerPlan(this.storage, this.settings);
      const receipt = await releaseBuilder(this.storage, env, id, token, { proposedRun, releaseRun });
      if (!receipt) return null;
      if (this.settings.THREAD_BUILDER_WATCHDOG === "1" && !await armCodingWatch(
        this.storage, receipt, (deadline) => this.storage.setAlarm(deadline))) return null;
      this.releaseWait.notify(receipt.builder_run_id);
      return receipt;
    });
  }

  async claimBuilder(id, token, proposedRun) {
    const env = await configuredOwnerPlan(this.storage, this.settings, proposedRun);
    const pending = await claimBuilder(this.storage, env, id, token, { proposedRun });
    if (pending?.phase !== "release_pending") return pending;
    const authorized = authorizeHeldBuilder(this.storage, env, id, pending);
    if (authorized) {
      if (!await armCodingWatch(this.storage, authorized, (deadline) => this.storage.setAlarm(deadline))) return null;
      return claimBuilder(this.storage, env, id, token, { proposedRun });
    }
    const signaled = await this.releaseWait.wait(pending.workflow_run_id, () => {
      const row = this.storage.sql.exec("SELECT id FROM builder_release WHERE id = ?", id).toArray()[0];
      const watch = this.storage.sql.exec("SELECT payload FROM coding_watch WHERE id = ?", id).toArray()[0];
      return row?.id === id && (this.settings.THREAD_BUILDER_WATCHDOG !== "1"
        || (watch && JSON.parse(watch.payload).phase === "armed"));
    });
    // The signal isn't authority. Re-check the token and durable exact release.
    return signaled ? claimBuilder(this.storage, env, id, token, { proposedRun }) : pending;
  }

  async submitBuilderCandidate(id, head, token) {
    const env = await configuredOwnerPlan(this.storage, this.settings);
    return submitBuilderCandidate(this.storage, env, id, head, token);
  }

  receiveConfirmerVerdict(id, head, verdict, digest, token) {
    return this.state.blockConcurrencyWhile(async () => receiveConfirmerVerdict(
      this.storage, await configuredOwnerPlan(this.storage, this.settings), id, head, verdict, digest, token,
      { arm: () => this.storage.setAlarm(Date.now()) },
    ));
  }

  verifyStagingRuntime(plan, token) {
    return this.state.blockConcurrencyWhile(() => verifyStagingRuntime(this.storage, this.settings, plan, token));
  }

  recordPreflightMailboxOidc(id, relayRun, token) {
    return this.state.blockConcurrencyWhile(() => recordPreflightMailboxComment(this.storage, this.settings, id, Date.now, fetch, { relayRun, token }));
  }

  recordPreflightMailboxComment(id) {
    return this.state.blockConcurrencyWhile(() => recordPreflightMailboxComment(this.storage, this.settings, id));
  }

  publishStagingBuildNotice(id, marker) {
    return this.state.blockConcurrencyWhile(async () => {
      const prefix = "threader-cloudflare-staging-build:v1:" + id + ":";
      if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) || !marker.startsWith(prefix)
        || !/^[a-f0-9]{40}:(success|failure|canceled):\d{4}-\d{2}-\d{2}T[0-9:.]+Z$/.test(marker.slice(prefix.length))) return false;
      const github = githubClient(this.settings.THREAD_NOTICE_GITHUB_TOKEN, fetch);
      return publishOnce(this.storage, github, marker);
    });
  }

  snapshot(action, id, value) {
    return snapshotAction(this.storage, action, id, value);
  }

  readReport() {
    return reportStatus(this.storage);
  }

  startReport(id, evidence) {
    return this.state.blockConcurrencyWhile(() => startReport(this.storage, id, evidence));
  }

  alarm() {
    return this.state.blockConcurrencyWhile(async () => {
      const ownerPreflight = await inspectOwnerPreflightAlarm(this.storage, this.settings);
      if (ownerPreflight) return ownerPreflight;
      const preflight = await inspectPreflightMailboxAlarm(this.storage, this.settings);
      if (preflight) return preflight;
      const staged = consumeConfirmerVerdict(this.storage);
      const watch = inspectCodingWatch(this.storage, Date.now(), staged);
      if (watch?.phase === "armed") await this.storage.setAlarm(watch.deadline);
      if (watch || staged) return staged ?? watch;
      return runReportAlarm(this.storage, this.settings);
    });
  }

  invoke(action, id) {
    return jobAction(this.storage, action, id);
  }
}

export default {
  async queue(batch, env) {
    return consumeStagingBuildBatch(batch, env.THREAD_JOBS);
  },
  fetch(req, env) {
    if (new URL(req.url).pathname === ownerPlanPath) return handleOwnerPlan(req, env);
    if (new URL(req.url).pathname === runtimeProofPath) return handleRuntimeIdentity(req, env);
    if (new URL(req.url).pathname === preflightMailboxPath) return handlePreflightMailbox(req, env);
    if (new URL(req.url).pathname === stagingRegressionPath) return runStagingRegression(req, env);
    return handle(req, env);
  },
};
