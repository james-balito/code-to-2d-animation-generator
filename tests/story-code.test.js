import test from "node:test";
import assert from "node:assert/strict";
import { parseStoryCode } from "../src/story-code.js";

test("parses the STORY shot, cast, and scene literal format", () => {
  const source = `const STORY = {
    part: 1,
    kuwento: 'Bakit bukas ang maleta?',
    cast: { yaya: { shirt: '#4f8a7b', laki: .6 } },
    shots: [
      { say: '"Bakit?"', set: 'kwarto', chars: [{ id: 'yaya', at: 'center' }], },
      { say: 'Tatlong araw na lang.', sfx: 'boing', }
    ],
  };`;

  const story = parseStoryCode(source);
  assert.equal(story.kuwento, "Bakit bukas ang maleta?");
  assert.equal(story.cast.yaya.shirt, "#4f8a7b");
  assert.equal(story.cast.yaya.laki, 0.6);
  assert.equal(story.shots[0].say, '"Bakit?"');
  assert.equal(story.shots[1].sfx, "boing");
});

test("returns null for ordinary story text", () => {
  assert.equal(parseStoryCode("A fox found a star. The end."), null);
});

test("rejects executable expressions rather than evaluating pasted code", () => {
  assert.throws(
    () => parseStoryCode("const STORY = { shots: [{ say: alert('unsafe') }] };"),
    /Only strings, numbers, booleans, arrays, and object literals are supported/,
  );
});

test("rejects missing shot narration", () => {
  assert.throws(
    () => parseStoryCode("const STORY = { shots: [{ set: 'kwarto' }] };"),
    /Shot 1 needs a non-empty say string/,
  );
});

test("keeps generated shot timing and rejects invalid duration values", () => {
  const story = parseStoryCode("const STORY = { shots: [{ say: 'Hello', duration: '2s', delayMs: 250 }] };");
  assert.equal(story.shots[0].duration, "2s");
  assert.equal(story.shots[0].delayMs, 250);
  assert.throws(
    () => parseStoryCode("const STORY = { shots: [{ say: 'Hello', duration: 0 }] };"),
    /Shot 1 has invalid timing/,
  );
});
