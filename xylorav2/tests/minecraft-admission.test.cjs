const test = require("node:test");
const assert = require("node:assert/strict");

async function fixture(options = {}) {
  const { createMinecraftAdmission } = await import("../lib/minecraft-admission.js");
  let time = 0, id = 0;
  const timers = new Map();
  const admitted = [], rejected = [];
  const queue = createMinecraftAdmission({
    ...options,
    now: () => time,
    schedule(fn, delay) {
      const handle = ++id;
      timers.set(handle, { fn, at: time + delay });
      return handle;
    },
    cancelTimer: handle => timers.delete(handle),
  });
  return {
    admitted, rejected,
    join(name) {
      return queue.enqueue(() => admitted.push({ name, at: time }),
        reason => rejected.push({ name, reason }));
    },
    advance(to) {
      for (;;) {
        const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > to) break;
        time = next[1].at;
        timers.delete(next[0]);
        next[1].fn();
      }
      time = to;
    },
    stall(to) {
      time = to;
      const due = [...timers.entries()].filter(([, timer]) => timer.at <= time);
      for (const [handle, timer] of due) {
        timers.delete(handle);
        timer.fn();
      }
    },
  };
}

test("a burst admits at most two players per second, without delaying an idle first join", async () => {
  const state = await fixture();
  for (let i = 0; i < 7; i++) state.join(String(i));
  state.advance(3000);
  assert.deepEqual(state.admitted.map(entry => entry.at), [0, 500, 1000, 1500, 2000, 2500, 3000]);
  state.advance(5000);
  state.join("idle");
  assert.deepEqual(state.admitted.at(-1), { name: "idle", at: 5000 });
});

test("disconnect cancellation frees capacity and never opens a stale backend connection", async () => {
  const state = await fixture({ maxWaiting: 2 });
  state.join("first");
  const cancel = state.join("disconnected");
  state.join("next");
  state.join("overflow");
  cancel();
  cancel();
  state.join("replacement");
  state.advance(1000);
  assert.deepEqual(state.admitted.map(entry => entry.name), ["first", "next", "replacement"]);
  assert.deepEqual(state.rejected, [{ name: "overflow", reason: "full" }]);
});

test("late timers do not admit a catch-up burst and expired waits are explicitly rejected", async () => {
  const state = await fixture();
  state.join("first");
  state.join("second");
  state.join("third");
  state.stall(5000);
  assert.deepEqual(state.admitted.map(entry => entry.at), [0, 5000]);
  state.advance(5500);
  assert.equal(state.admitted.at(-1).at, 5500);
  state.join("expired");
  state.stall(26000);
  assert.equal(state.admitted.length, 3);
  assert.deepEqual(state.rejected, [{ name: "expired", reason: "timeout" }]);
});
