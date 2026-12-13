import { DurableObject } from "cloudflare:workers";
import { init, jobAction } from "./job.mjs";
import { handle } from "./route.mjs";
import { reportStatus, startReport, wakeReport } from "./report.mjs";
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
    if (this.settings.THREAD_REPORT_PILOT !== "1") return;
    return this.state.blockConcurrencyWhile(() => wakeReport(this.storage));
  }

  invoke(action, id) {
    return jobAction(this.storage, action, id);
  }
}

export default { fetch: handle };
