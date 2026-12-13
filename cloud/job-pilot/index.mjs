import { DurableObject } from "cloudflare:workers";
import { init, jobAction } from "./job.mjs";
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
    initSnapshots(this.storage.sql);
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
    return this.state.blockConcurrencyWhile(() => runReportAlarm(this.storage, this.settings));
  }

  invoke(action, id) {
    return jobAction(this.storage, action, id);
  }
}

export default { fetch: handle };
