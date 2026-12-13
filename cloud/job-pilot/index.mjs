import { DurableObject } from "cloudflare:workers";
import { init, jobAction } from "./job.mjs";
import { handle } from "./route.mjs";

export class ThreadJob extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.storage = ctx.storage;
    init(this.storage.sql);
  }

  invoke(action, id) {
    return jobAction(this.storage, action, id);
  }
}

export default { fetch: handle };
