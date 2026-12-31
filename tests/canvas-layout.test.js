import test from "node:test";
import assert from "node:assert/strict";
import { getCanvasWorldBounds, getCoverRect } from "../src/canvas-layout.js";

test("expands the visible scene bounds for camera zoom and pan", () => {
  const context = {
    getTransform: () => ({ a: 0.8, b: 0, c: 0, d: 0.8, e: 140, f: 90 }),
  };

  const bounds = getCanvasWorldBounds(context, 720, 1280);
  assert.ok(Math.abs(bounds.x + 175) < 1e-9);
  assert.ok(Math.abs(bounds.y + 112.5) < 1e-9);
  assert.ok(Math.abs(bounds.width - 900) < 1e-9);
  assert.ok(Math.abs(bounds.height - 1600) < 1e-9);
});

test("cover-crops a landscape video across the full transformed portrait bounds", () => {
  const bounds = { x: -175, y: -112.5, width: 900, height: 1600 };
  const rect = getCoverRect(1920, 1080, bounds);

  assert.ok(rect.x <= bounds.x);
  assert.ok(rect.y <= bounds.y);
  assert.ok(rect.x + rect.width >= bounds.x + bounds.width);
  assert.ok(rect.y + rect.height >= bounds.y + bounds.height);
});

test("rejects empty video or viewport dimensions", () => {
  assert.throws(() => getCoverRect(0, 1080, { x: 0, y: 0, width: 720, height: 1280 }), RangeError);
});
