/** A one-shot notification, never proof of approval. The caller must
 * re-read the durable release and separately acquire the atomic claim. */
export function releaseWaiter({ timeoutMs = 60_000, capacity = 2 } = {}) {
  const pending = new Map();
  return {
    wait(runId, readRelease) {
      if (pending.has(runId) || pending.size >= capacity) return Promise.resolve(false);
      return new Promise((resolve, reject) => {
        const finish = (notice, error) => {
          if (pending.get(runId) !== wake) return;
          pending.delete(runId);
          clearTimeout(timer);
          if (error) reject(error);
          else resolve(notice);
        };
        const wake = () => finish(true);
        const timer = setTimeout(() => finish(false), timeoutMs);
        pending.set(runId, wake);
        // Register before reading so a committed release cannot fall in the gap.
        Promise.resolve().then(readRelease).then((released) => {
          if (released === true) wake();
        }, (error) => finish(false, error));
      });
    },
    notify(runId) {
      pending.get(runId)?.();
    },
  };
}
