import test from "node:test";
import assert from "node:assert/strict";
import { buildSceneTimeline, getShotTiming } from "../src/animation-timing.js";

test("uses script durations and applies delays before each shot", () => {
  const timeline = buildSceneTimeline([
    { text: "First line", shot: { duration: 2, delay: 1 } },
    { text: "Second line", shot: { dur: "3s", delayMs: 500 } },
  ]);

  assert.deepEqual(timeline, [
    { start: 1, duration: 2, end: 3 },
    { start: 3.5, duration: 3, end: 6.5 },
  ]);
});

test("keeps explicit script timing and allocates remaining audio time to untimed shots", () => {
  const timeline = buildSceneTimeline([
    { text: "First line", shot: { duration: 2, delay: 1 } },
    { text: "A longer untimed narration line", shot: {} },
  ], 10, true);

  assert.deepEqual(timeline, [
    { start: 1, duration: 2, end: 3 },
    { start: 3, duration: 7, end: 10 },
  ]);
});

test("does not stretch explicit shot durations when they do not match audio length", () => {
  const timeline = buildSceneTimeline([
    { text: "First shot", shot: { duration: 2 } },
    { text: "Second shot", shot: { duration: 3 } },
  ], 10, true);

  assert.deepEqual(timeline, [
    { start: 0, duration: 2, end: 2 },
    { start: 2, duration: 3, end: 10 },
  ]);
});

test("fits fully untimed shots to the audio using narration word counts", () => {
  const timeline = buildSceneTimeline([
    { text: "One two", shot: {} },
    { text: "One two three four", shot: {} },
  ], 12, true);

  assert.deepEqual(timeline, [
    { start: 0, duration: 4, end: 4 },
    { start: 4, duration: 8, end: 12 },
  ]);
});

test("estimates untimed shots from their narration length", () => {
  assert.ok(getShotTiming({}, "A short line.").duration < getShotTiming({}, "This is a much longer narrated line.").duration);
});

test("rejects invalid and zero-length scripted durations", () => {
  assert.throws(() => getShotTiming({ duration: -1 }), /cannot be negative/);
  assert.throws(() => getShotTiming({ duration: 0 }), /greater than zero/);
  assert.throws(() => getShotTiming({ delay: "later" }), /must be a number/);
});
