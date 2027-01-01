/**
 * Delete request_logs older than a configurable age.
 * retentionDays === 0 disables cleanup.
 *
 * @param {{
 *   store: { deleteRequestLogsBefore: (cutoffIso: string) => number },
 *   retentionDays: number,
 *   intervalMs: number,
 *   now?: () => number,
 *   logger?: { error: Function },
 *   setIntervalFn?: typeof setInterval,
 *   clearIntervalFn?: typeof clearInterval,
 * }} deps
 */
export function createLogRetention({
  store,
  retentionDays,
  intervalMs,
  now = Date.now,
  logger = console,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
}) {
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;

  function run() {
    if (!retentionDays) return 0;
    const cutoff = new Date(now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
    try {
      return store.deleteRequestLogsBefore(cutoff);
    } catch (error) {
      logger.error('Failed to delete expired request logs', error);
      return 0;
    }
  }

  function start() {
    run();
    if (!retentionDays || timer) return;
    timer = setIntervalFn(run, intervalMs);
    timer.unref?.();
  }

  function stop() {
    if (!timer) return;
    clearIntervalFn(timer);
    timer = null;
  }

  return {
    run,
    start,
    stop,
    getTimer() {
      return timer;
    },
  };
}
