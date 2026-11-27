import test from "node:test";
import assert from "node:assert/strict";

import {
  buildLineGeometry,
  buildPieSegments,
  escapeSvgText
} from "../../js/charts.js";

test("pie geometry keeps one category as a complete circle", () => {
  const segments = buildPieSegments(
    [{ label: "Food", amount: 100, percentage: 100 }],
    200
  );

  assert.equal(segments.length, 1);
  assert.equal(segments[0].fullCircle, true);
});

test("pie geometry splits multiple categories without NaN paths", () => {
  const segments = buildPieSegments(
    [
      { label: "Food", amount: 75, percentage: 75 },
      { label: "Travel", amount: 25, percentage: 25 }
    ],
    200
  );

  assert.equal(segments.length, 2);
  assert.ok(segments.every(segment => !segment.path.includes("NaN")));
});

test("line geometry is safe for empty data and preserves labels", () => {
  const points = buildLineGeometry([], 300, 160);
  assert.deepEqual(points, []);

  const actual = buildLineGeometry(
    [{ label: "Mon", amount: 20 }, { label: "Tue", amount: 40 }],
    300,
    160
  );
  assert.equal(actual.length, 2);
  assert.equal(actual[1].label, "Tue");
  assert.ok(actual[1].x > actual[0].x);
});

test("SVG text escaping prevents markup injection", () => {
  assert.equal(escapeSvgText("<script>"), "&lt;script&gt;");
});
