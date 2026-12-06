const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "../emotes");
const names = {
  waving: "Wave", clap: "Clap", point: "Point", palm: "Facepalm", crying: "Cry",
  dance_caramel: "Caramel", dance_club: "Club Dance", dance_kick: "Kick Dance",
  dance_backflip: "Backflip", dance_potion: "Potion Dance"
};
const pivots = {
  head: [0, 0, 0], torso: [0, 0, 0], body: [0, 0, 0],
  rightArm: [-5, 2, 0], leftArm: [5, 2, 0],
  rightLeg: [-1.9, 12, 0.1], leftLeg: [1.9, 12, 0.1]
};

function ease(name = "LINEAR", t) {
  name = name.toUpperCase().replace(/^EASE/, "");
  if (name === "LINEAR") return t;
  if (name === "CONSTANT") return 0;
  const match = /^(INOUT|IN|OUT)(QUAD|QUART|SINE|EXPO|CIRC)$/.exec(name);
  if (!match) throw new Error(`Unsupported source easing: ${name}`);
  const power = match[2];
  const inside = x => {
    if (power === "QUAD") return x * x;
    if (power === "QUART") return x ** 4;
    if (power === "SINE") return 1 - Math.cos(x * Math.PI / 2);
    if (power === "EXPO") return x === 0 ? 0 : 2 ** (10 * x - 10);
    return 1 - Math.sqrt(Math.max(0, 1 - x * x));
  };
  if (match[1] === "IN") return inside(t);
  if (match[1] === "OUT") return 1 - inside(1 - t);
  return t < 0.5 ? inside(t * 2) / 2 : 1 - inside((1 - t) * 2) / 2;
}

function sample(frames, tick, initial, source, loop, start, end) {
  if (!frames.length) return initial;
  if (loop) {
    const cycle = frames.filter(frame => frame.tick >= start && frame.tick <= source.endTick);
    if (!cycle.length) return frames.filter(frame => frame.tick <= start).at(-1)?.value ?? initial;
    const period = end - start;
    const before = cycle.filter(frame => frame.tick <= tick).at(-1)
      || { ...cycle.at(-1), tick: cycle.at(-1).tick - period };
    const after = cycle.find(frame => frame.tick > tick)
      || { ...cycle[0], tick: cycle[0].tick + period };
    return interpolate(before, after, tick, source);
  }
  let before = frames.filter(frame => frame.tick <= tick).at(-1)
    || { tick: source.beginTick ?? 0, value: initial };
  let after = frames.find(frame => frame.tick > tick);
  if (!after && tick < source.endTick) after = { ...before, tick: source.endTick };
  if (!after) {
    before = { ...before, tick: Math.max(before.tick, source.endTick) };
    after = { tick: end, value: initial };
  }
  return interpolate(before, after, tick, source);
}

function interpolate(before, after, tick, source) {
  if (after.tick <= before.tick) return before.value;
  const t = Math.max(0, Math.min(1, (tick - before.tick) / (after.tick - before.tick)));
  const eased = ease((source.easeBeforeKeyframe ? after : before).easing, t);
  return before.value + (after.value - before.value) * eased;
}

function rotationMatrix([x, y, z]) {
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y);
  const cz = Math.cos(z), sz = Math.sin(z);
  // Native ModelPart/root rotations are ZYX; RP Engine composes XYZ.
  return [
    [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
    [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
    [-sy, cy * sx, cy * cx]
  ];
}

function xyz(matrix, previous) {
  const y = Math.asin(Math.max(-1, Math.min(1, matrix[0][2])));
  const values = Math.abs(Math.cos(y)) > 1e-7
    ? [Math.atan2(-matrix[1][2], matrix[2][2]), y, Math.atan2(-matrix[0][1], matrix[0][0])]
    : [Math.atan2(matrix[2][1], matrix[1][1]), y, 0];
  const candidates = [values, [values[0] + Math.PI, Math.PI - values[1], values[2] + Math.PI]]
    .map(candidate => candidate.map((value, axis) => {
      const degrees = value * 180 / Math.PI;
      return previous ? degrees + Math.round((previous[axis] - degrees) / 360) * 360 : degrees;
    }));
  return !previous ? candidates[0] : candidates.sort((a, b) =>
    a.reduce((sum, value, axis) => sum + (value - previous[axis]) ** 2, 0)
    - b.reduce((sum, value, axis) => sum + (value - previous[axis]) ** 2, 0))[0];
}

function convertAnimation(document, id) {
  const source = document.emote;
  if (!source || !Array.isArray(source.moves) || !Number.isInteger(source.endTick) || source.endTick <= 0) {
    throw new Error(`Unsupported animation format: ${id}`);
  }
  const loop = source.isLoop === true || source.isLoop === "true";
  const start = loop ? source.returnTick ?? 0 : 0;
  const end = loop ? source.endTick + 1 : source.stopTick ?? source.endTick + 1;
  if (!Number.isInteger(start) || start < 0 || start >= end) throw new Error(`Invalid loop bounds: ${id}`);
  const animators = {};
  for (const [part, pivot] of Object.entries(pivots)) {
    const wholeBody = part === "body" || (part === "torso" && (document.version ?? 1) < 3);
    const bone = wholeBody ? "root" : part === "torso" ? "body" : part;
    const axes = ["pitch", "yaw", "roll", "x", "y", "z", "scaleX", "scaleY", "scaleZ"];
    const initial = [0, 0, 0, ...pivot, 1, 1, 1];
    const tracks = axes.map((axis, index) => {
      const frames = new Map();
      for (const move of source.moves) {
        if (move[part]?.[axis] === undefined) continue;
        let value = move[part][axis];
        if (!Number.isFinite(value) || !Number.isInteger(move.tick)) throw new Error(`Invalid ${id} ${part} keyframe`);
        if (index < 3) value = (source.degrees === false ? value : value * Math.PI / 180)
          + (move.turn ?? 0) * Math.PI * 2;
        ease(move.easing, 0);
        frames.set(move.tick, { tick: move.tick, value, easing: move.easing });
      }
      return [...frames.values()].sort((a, b) => a.tick - b.tick);
    });
    if (!tracks.some(track => track.length)) continue;
    if (animators[bone]) throw new Error(`Conflicting whole-body tracks in ${id}`);
    const channels = { rotation: [], position: [], scale: [] };
    let previous;
    const count = (end - start) * 3;
    for (let step = 0; step <= count; step++) {
      const tick = start + step / 3;
      const values = tracks.map((track, axis) =>
        sample(track, loop && step === count ? start : tick, initial[axis], source, loop, start, end));
      const matrix = rotationMatrix(values.slice(0, 3).map((value, axis) =>
        !wholeBody && axis < 2 ? -value : value));
      const rotation = xyz(matrix, previous);
      previous = rotation;
      const scale = values.slice(6);
      // Root positions are blocks before the native model flip; local positions are pixels.
      const position = values.slice(3, 6).map((value, axis) =>
        wholeBody ? value * 16 : (value - pivot[axis]) * (axis < 2 ? -1 : 1));
      const offset = wholeBody ? [0, -0.8, 0]
        : part === "rightArm" ? [1, 0, 0] : part === "leftArm" ? [-1, 0, 0] : [0, 0, 0];
      for (let axis = 0; axis < 3; axis++) {
        position[axis] += offset[axis]
          - matrix[axis].reduce((sum, value, column) => sum + value * scale[column] * offset[column], 0);
      }
      const time = step / 60;
      for (const [channel, value] of Object.entries({ rotation, position, scale })) {
        channels[channel].push({ time, value, interpolation: "linear" });
      }
    }
    if (!tracks.slice(6).some(track => track.length)) delete channels.scale;
    animators[bone] = channels;
  }
  const rootFrames = animators.root;
  delete animators.root;
  return { name: id, length: (end - start) / 20, loop, animators, ...(rootFrames ? { root: rootFrames } : {}) };
}

function convertBundle() {
  return Object.fromEntries(Object.keys(names).map(id => [
    id, convertAnimation(JSON.parse(fs.readFileSync(path.join(root, "source", `${id}.json`), "utf8")), id)
  ]));
}

if (require.main === module) {
  const content = JSON.stringify(convertBundle()) + "\n";
  if (content.length > 3145728) throw new Error("The animation bundle exceeds RP Engine's YAML document limit");
  fs.writeFileSync(path.join(root, "community.json"), content);
}
module.exports = { convertAnimation, convertBundle };
