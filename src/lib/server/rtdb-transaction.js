import "server-only";

const CACHE_PRIME_TIMEOUT_MS = 10_000;

/**
 * Runs a Firebase RTDB transaction after priming the ref's local sync cache
 * with an active `.on("value")` listener.
 *
 * In `@firebase/database` (used by `firebase-admin` in serverless runtimes),
 * `ref.transaction(updateFn)` invokes `updateFn(null)` synchronously on a cold
 * ref. Any callback that aborts on `null` (returning `undefined`) aborts
 * locally without contacting the server. Keeping a value listener attached for
 * the duration of the transaction guarantees `current` reflects the live
 * server value.
 */
export async function runRtdbTransaction(
  ref,
  updateFn,
  { timeoutMs = CACHE_PRIME_TIMEOUT_MS } = {},
) {
  let listener;
  let timeout;

  try {
    await new Promise((resolve, reject) => {
      let settled = false;
      listener = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error("Timed out syncing Realtime Database state."));
        }
      }, timeoutMs);
      ref.on("value", listener, (error) => {
        if (!settled) {
          settled = true;
          reject(error);
        }
      });
    });

    return await ref.transaction(updateFn);
  } finally {
    clearTimeout(timeout);
    if (listener) ref.off("value", listener);
  }
}
