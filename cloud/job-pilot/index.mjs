import { DurableObject } from "cloudflare:workers";
import { init, jobAction } from "./job.mjs";
import { claimBuilder, initBuilderClaims, submitBuilderCandidate, receiveConfirmerVerdict, consumeConfirmerVerdict, releaseBuilder } from "./builder-claim.mjs";
import { handle } from "./route.mjs";
import { reportStatus, runReportAlarm, startReport } from "./report.mjs";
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
  }

  releaseBuilder(id, token) {
    return releaseBuilder(this.storage, this.settings, id, token);
  }

  claimBuilder(id, token) {
    return claimBuilder(this.storage, this.settings, id, token);
  }

  submitBuilderCandidate(id, head, token) {
    return submitBuilderCandidate(this.storage, this.settings, id, head, token);
  }

  receiveConfirmerVerdict(id, head, verdict, digest, token) {
    return this.state.blockConcurrencyWhile(() => receiveConfirmerVerdict(
      this.storage, this.settings, id, head, verdict, digest, token,
      { arm: () => this.storage.setAlarm(Date.now()) },
    ));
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
      const staged = consumeConfirmerVerdict(this.storage);
      if (staged) return staged;
      return runReportAlarm(this.storage, this.settings);
    });
  }

  invoke(action, id) {
    return jobAction(this.storage, action, id);
  }
}

export default { fetch: handle };
