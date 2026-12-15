import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { initSnapshots, snapshotAction } from "./snapshot.mjs";
import { runStagingRegression, stagingRegressionPath } from "./staging-regression.mjs";

const fixture = "c".repeat(32);
const secret = "a".repeat(64);
const request = (headers={}, path=stagingRegressionPath) => new Request("https://staging.example"+path, {
  method:"POST", headers: { authorization: "Bearer "+secret, "x-thread-fixture": fixture, ...headers },
});
test("disabled, wrong method, and bad credentials do not touch storage",async()=>{
  const env = { THREAD_STAGING_REGRESSION:"1",THREAD_REGRESSION_SECRET:secret,
    THREAD_JOBS:{getByName(){throw Error("must not be called");}} };
  for (const [req, settings] of [[request(),{...env,THREAD_STAGING_REGRESSION:"0"}],
    [request({authorization:"Bearer "+"0".repeat(64)}),env],
    [request({},stagingRegressionPath+"?example=1"),env],
    [new Request("https://staging.example"+stagingRegressionPath),env]]) {
    assert.equal((await runStagingRegression(req,settings)).status,404);
  }
});
test("authorized separate fixture tests late pending and does not replay", async(t)=>{
  const db=new DatabaseSync(":memory:"); t.after(()=>db.close());
  const store={sql:{exec(q,...a){const st=db.prepare(q);return /^SELECT/.test(q)?{toArray:()=>st.all(...a)}:st.run(...a);}}};
  store.transactionSync = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };
  initSnapshots(store.sql);
  const env={THREAD_STAGING_REGRESSION:"1",THREAD_REGRESSION_SECRET:secret,
    THREAD_JOBS:{getByName(name){assert.equal(name,"regression:test-one:"+fixture);return {
      snapshot:(action,id,v)=>snapshotAction(store,action,id,v),
    };}}};
  const res=await runStagingRegression(request(),env);
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{ok:true,fixture,completed:"PASS",delayed:"snapshot_run_already_terminal",newRun:"PENDING"});
  assert.equal((await runStagingRegression(request(),env)).status,409);
});
