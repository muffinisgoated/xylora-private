const test = require("node:test");
const assert = require("node:assert/strict");
const { convertAnimation, convertBundle: convert } = require("./convert-emotes.cjs");

test("whole-body motion is separate from torso motion and does not name an unsupported root bone", () => {
  const animations = convert();
  assert.ok(JSON.stringify(animations).length < 3145728, "RP Engine must be able to parse the real bundle");
  const club = animations.dance_club;
  assert.ok(club.root.rotation.some(frame => Math.abs(frame.value[1]) > 10));
  assert.ok(club.animators.body.rotation.length > 1);
  for (const animation of Object.values(animations)) {
    assert.equal(animation.animators.root, undefined);
  }
});

test("the bundle imports real dances instead of the four procedural placeholders", () => {
  const animations = convert();
  for (const id of ["dance_groove", "dance_shuffle", "dance_sway", "dance_pulse"]) {
    assert.equal(animations[id], undefined);
  }
  assert.equal(animations.dance_backflip.loop, false);
  assert.equal(animations.dance_potion.loop, true);
  assert.ok(animations.dance_backflip.root.rotation.some(frame => Math.abs(frame.value[0]) > 90));
  for (const animation of Object.values(animations)) {
    const frames = [...Object.values(animation.animators), animation.root || {}]
      .flatMap(channels => Object.values(channels)).flat();
    for (const frame of frames) {
      assert.ok(frame.time >= 0 && frame.time <= animation.length + 1e-8);
      assert.ok(frame.value.every(Number.isFinite));
    }
  }
});

test("legacy torso moves the whole avatar while version 3 keeps torso and root separate", () => {
  const emote = { endTick: 20, degrees: false, moves: [
    { tick: 0, torso: { x: 1, y: 2, z: 3, pitch: 0, yaw: 0, roll: 0 } }
  ] };
  const old = convertAnimation({ emote }, "old");
  assert.deepEqual(old.root.position[0].value, [16, 32, 48]);
  assert.equal(old.animators.body, undefined);
  const modern = convertAnimation({ version: 3, emote }, "modern");
  assert.equal(modern.root, undefined);
  assert.deepEqual(modern.animators.body.position[0].value, [-1, -2, 3]);
});

test("independent axes retain their easing when another axis inserts a keyframe", () => {
  const animation = convertAnimation({ emote: { endTick: 10, degrees: false, moves: [
    { tick: 0, easing: "EASEINQUAD", head: { pitch: 0 } },
    { tick: 5, head: { yaw: 0 } },
    { tick: 10, head: { pitch: 2 } }
  ] } }, "axes");
  const halfway = animation.animators.head.rotation.find(frame => frame.time === 0.25);
  assert.ok(Math.abs(halfway.value[0] + 0.5 * 180 / Math.PI) < 1e-8);
  const degrees = convertAnimation({ emote: { endTick: 10, moves: [
    { tick: 0, head: { pitch: 30 } }
  ] } }, "degrees");
  assert.ok(Math.abs(degrees.animators.head.rotation[0].value[0] + 30) < 1e-8);
});

test("retargeted multi-axis poses reproduce native ZYX rather than reusing its Euler angles", () => {
  const angles = [0.6, 0.4, 0.2];
  const animation = convertAnimation({ emote: { endTick: 10, degrees: false, moves: [
    { tick: 0, head: { pitch: angles[0], yaw: angles[1], roll: angles[2] } }
  ] } }, "order");
  const target = animation.animators.head.rotation[0].value.map(value => value * Math.PI / 180);
  function rotate(vector, axis, angle) {
    const result = [...vector];
    const i = (axis + 1) % 3, j = (axis + 2) % 3;
    result[i] = vector[i] * Math.cos(angle) - vector[j] * Math.sin(angle);
    result[j] = vector[i] * Math.sin(angle) + vector[j] * Math.cos(angle);
    return result;
  }
  for (const point of [[0, 8, 0], [4, 2, -4]]) {
    const native = [0, 1, 2].reduce((value, axis) =>
      rotate(value, axis, angles[axis] * (axis < 2 ? -1 : 1)), point);
    const puppet = [2, 1, 0].reduce((value, axis) => rotate(value, axis, target[axis]), point);
    assert.ok(Math.hypot(...native.map((value, axis) => value - puppet[axis])) < 1e-8);
  }
});
