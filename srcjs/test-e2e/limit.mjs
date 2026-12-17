// A check that never settles (a page promise that never resolves) would
// otherwise hang the whole suite until CI gives up hours later. Fail it by
// name instead, and let the remaining checks run.
export const CHECK_LIMIT_MS = Number(process.env.CHECK_LIMIT_MS) || 120_000;

export function withinLimit(promise, ms = CHECK_LIMIT_MS) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms / 1000} s`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}
