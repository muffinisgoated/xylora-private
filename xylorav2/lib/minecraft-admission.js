export function createMinecraftAdmission({
  intervalMs = 500,
  maxWaiting = 40,
  maxWaitMs = 20_000,
  now = Date.now,
  schedule = setTimeout,
  cancelTimer = clearTimeout,
} = {}) {
  const queue = [];
  let nextAt = 0;
  let timer = null;

  function pump() {
    timer = null;
    while (queue.length && queue[0].expiresAt <= now()) {
      const entry = queue.shift();
      entry.pending = false;
      entry.reject("timeout");
    }
    if (!queue.length) return;
    if (now() < nextAt) {
      timer = schedule(pump, nextAt - now());
      return;
    }
    const entry = queue.shift();
    entry.pending = false;
    nextAt = now() + intervalMs;
    entry.admit();
    if (queue.length) timer = schedule(pump, intervalMs);
  }

  return {
    enqueue(admit, reject) {
      if (queue.length >= maxWaiting) {
        reject("full");
        return () => {};
      }
      const entry = { admit, reject, expiresAt: now() + maxWaitMs, pending: true };
      queue.push(entry);
      if (timer === null) pump();
      return () => {
        if (!entry.pending) return;
        entry.pending = false;
        queue.splice(queue.indexOf(entry), 1);
        if (!queue.length && timer !== null) {
          cancelTimer(timer);
          timer = null;
        }
      };
    },
  };
}
