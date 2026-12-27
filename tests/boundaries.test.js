import test from "node:test";
import assert from "node:assert/strict";
import { edgeKey, sharedBorders } from "../scripts/boundaries.js";

test("shared outlines include enclaves but exclude coastlines and single-point contacts", () => {
  const outer = [[0, 0], [5, 0], [5, 5], [0, 5], [0, 0]];
  const inner = [[1, 1], [1, 2], [2, 1], [1, 1]];
  const island = [[5, 5], [6, 6], [7, 5], [5, 5]];
  const borders = sharedBorders([
    { properties: { ADM0_A3: "A" }, geometry: { type: "Polygon", coordinates: [outer, inner] } },
    { properties: { ADM0_A3: "B" }, geometry: { type: "Polygon", coordinates: [inner.toReversed()] } },
    { properties: { ADM0_A3: "C" }, geometry: { type: "MultiPolygon", coordinates: [[island]] } },
  ]);
  assert.equal(borders.size, 3);
  assert.ok(borders.has(edgeKey(inner[0], inner[1])));
  assert.ok(!borders.has(edgeKey(outer[1], outer[2])));
  assert.ok(!borders.has(edgeKey(island[0], island[1])));
});
