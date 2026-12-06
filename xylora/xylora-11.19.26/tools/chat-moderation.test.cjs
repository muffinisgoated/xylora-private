const test = require("node:test");
const assert = require("node:assert/strict");
const { langscore, createSpamGuard } = require("../chat-moderation.cjs");

test("allows casual swearing but rejects directed abuse", () => {
  assert.equal(langscore("fuck, that was close"), "");
  assert.equal(langscore("that was fucking awesome"), "");
  assert.equal(langscore("fuck you"), "targeted abuse");
  assert.equal(langscore("you are a fucking idiot"), "targeted abuse");
  assert.equal(langscore("kill yourself"), "targeted abuse");
});

test("spam guard limits bursts and repeated messages across rooms, then expires", () => {
  let now = 100000;
  const guard = createSpamGuard(() => now);
  assert.equal(guard.check("alice", "Hello!"), "");
  now += 1000;
  assert.equal(guard.check("alice", "HELLO"), "");
  now += 1000;
  assert.match(guard.check("alice", "hello..."), /repeated/);
  assert.equal(guard.check("bob", "hello"), "");
  assert.equal(guard.check("alice", "one"), "");
  assert.equal(guard.check("alice", "two"), "");
  assert.match(guard.check("alice", "three"), /too many/);
  now += 60001;
  guard.prune();
  assert.equal(guard.check("alice", "hello"), "");
});

test("spam guard catches obfuscated repetition and character flooding", () => {
  let now = 100000;
  const guard = createSpamGuard(() => now);
  assert.equal(guard.check("alice", "heyyy there"), "");
  now += 1500;
  assert.equal(guard.check("alice", "heyyyy t\u200bhere!!"), "");
  now += 1500;
  assert.match(guard.check("alice", "HEYYYY there"), /repeated/);
  assert.match(guard.check("bob", "x".repeat(25)), /repeated characters/);
  assert.equal(guard.check("bob", "🔥🔥"), "");
  assert.equal(guard.check("bob", "🔥🔥"), "");
  assert.match(guard.check("bob", "🔥🔥"), /repeated/);
});

test("rejects normalized sexual content and slurs", () => {
  assert.equal(langscore("p.o.r.n"), "sexual content");
  assert.equal(langscore("h3ntai"), "sexual content");
  assert.equal(langscore("sexting"), "sexual content");
  assert.equal(langscore("analysis"), "");
  assert.equal(langscore("rule34"), "sexual content");
  assert.equal(langscore("n\u200bigg"), "slur");
});

test("blocks inappropriate expressions of interest in minors without blocking ordinary family discussion", () => {
  for (const text of ["I LIKE LITTLE KIDS", "i l.i.k.e l.i.t.t.l.e k.i.d.s", "I'm attracted to kids"]) {
    assert.equal(langscore(text), "unsafe content involving minors");
  }
  for (const text of ["I love my kids", "the little kids are playing", "I like this game"]) {
    assert.equal(langscore(text), "");
  }
});
