// Private Cloudflare binding probe. No caller-controlled model input.
const model = "@cf/ibm-granite/granite-4.0-h-micro";
const tokenPattern = /^[A-Za-z0-9_-]{32,128}$/;
const encoder = new TextEncoder();

function json(code, value, extra = {}) {
  return Response.json(value, { status: code, headers: {
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra,
  } });
}

function receipt(code, value) {
  const result = { ...value, receipt_id: crypto.randomUUID() };
  console.log(JSON.stringify({
    event: "thread_worker_probe", status: result.status, receipt_id: result.receipt_id,
    ...(result.reason ? { reason: result.reason } : {}),
  }));
  return json(code, result);
}

async function matches(a, b) {
  const [left, right] = await Promise.all([a, b].map(async (value) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)))
  ));
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

async function requestIsEmpty(req) {
  const length = req.headers.get("Content-Length");
  if (length !== null && length !== "0") return false;
  if (req.body === null) return true;
  // Cloudflare can provide an empty stream even for a POST with no payload.
  // Inspect only enough to prove EOF; never buffer caller-supplied bytes.
  const reader = req.body.getReader();
  try {
    for (let i = 0; i < 4; i++) {
      const { done, value } = await reader.read();
      if (done) return true;
      if (value?.byteLength !== 0) return false;
    }
    return false;
  } catch {
    return false;
  } finally {
    reader.releaseLock();
  }
}

function capabilities(env) {
  const enabled = env.THREAD_FREE_PILOT === "1";
  const bound = typeof env.AI?.run === "function";
  return {
    project: "Thread",
    purpose: "A supervised assistant for scoped tasks and reviewable GitHub work.",
    runtime: "cloudflare_worker_pilot",
    source_of_truth: "shawnfra2013/Oden2-",
    device_required: false,
    capabilities: {
      capability_report: true,
      fixed_model_probe: !enabled ? "disabled" : bound ? "configured_not_verified" : "binding_missing",
      general_chat: false,
      task_execution: false,
      github_write: false,
      private_memory_edit: false,
      self_modify: false,
      train_weights: false,
    },
    model: enabled && bound ? model : null,
  };
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const secret = env.THREAD_PROBE_SECRET;
    const about = url.pathname === "/about";
    if ((!about && url.pathname !== "/probe") || url.search
        || (!about && env.THREAD_FREE_PILOT !== "1")
        || typeof secret !== "string" || !tokenPattern.test(secret)) {
      return json(404, { status: "BLOCKED", reason: "probe_unavailable" });
    }
    const method = about ? "GET" : "POST";
    if (req.method !== method) {
      return json(405, { status: "BLOCKED", reason: "method_not_allowed" }, { Allow: method });
    }
    const authorization = req.headers.get("Authorization") ?? "";
    const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!tokenPattern.test(supplied) || !(await matches(supplied, secret))) {
      return json(401, { status: "BLOCKED", reason: "authentication_required" });
    }
    if (!(await requestIsEmpty(req))) return json(400, { status: "BLOCKED", reason: "body_not_allowed" });
    if (about) return json(200, capabilities(env));
    if (typeof env.AI?.run !== "function") {
      return receipt(503, { status: "BLOCKED", reason: "binding_missing" });
    }

    let reply;
    try {
      reply = await env.AI.run(model, {
        messages: [{ role: "user", content: "What is 2 + 3? Reply with just the number." }],
        max_tokens: 32, temperature: 0.1, stream: false,
      });
    } catch {
      return receipt(503, { status: "FAIL", reason: "provider_unavailable" });
    }
    let answer = reply?.response;
    if (reply && Object.hasOwn(reply, "choices")) {
      const choice = Array.isArray(reply.choices) && reply.choices.length === 1
        ? reply.choices[0] : null;
      answer = choice?.finish_reason === "stop" ? choice.message?.content : null;
    }
    if (typeof answer !== "string" || answer.trim() !== "5") {
      return receipt(502, { status: "FAIL", reason: "unexpected_reply" });
    }
    return receipt(200, { status: "PASS", provider: "workers_ai_binding", model });
  },
};

export { matches, requestIsEmpty, tokenPattern };
