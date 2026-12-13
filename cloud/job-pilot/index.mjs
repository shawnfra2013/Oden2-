import { DurableObject } from "cloudflare:workers";
import { init, jobAction } from "./job.mjs";
import { handle } from "./route.mjs";
import { initSnapshots, snapshotAction } from "./snapshot.mjs";

export class ThreadJob extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.storage = ctx.storage;
    init(this.storage.sql);
    initSnapshots(this.storage.sql);
  }

  snapshot(action, id, value) {
    return snapshotAction(this.storage, action, id, value);
  }

  invoke(action, id) {
    return jobAction(this.storage, action, id);
  }
}

export default { fetch: handle };
