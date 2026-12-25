// Checks the chart options built from a view: value axis ranges, the change scale, and the trail.

import assert from "node:assert/strict";
import { test } from "node:test";
import * as echarts from "echarts";
import { lineOption, sparkRange, trailOption, yRange } from "../site/benchtrail/core/chart-option.js";
import { readConfig, suiteSettings } from "../site/benchtrail/core/config.js";
import { buildSuite } from "../site/benchtrail/core/history.js";
import { parseLink } from "../site/benchtrail/core/link.js";
import { buildView } from "../site/benchtrail/core/view.js";

const THEME = {
  bg: "#fff",
  ink: "#000",
  ink2: "#333",
  muted: "#666",
  grid: "#eee",
  axis: "#999",
  rule: "#ddd",
  accent: "#07f",
  worse: "#f00",
  better: "#0a0",
  noise: "#ccc",
  font: "sans-serif",
  series: ["#07f", "#f80", "#0aa", "#a5d", "#da0", "#c4a", "#a72", "#48b"],
};

const settings = readConfig({});

/**
 * A suite of one benchmark, with its value at each run, or null for a run that did not record it.
 * @param {Array<number | null>} values
 */
const suiteOf = (values) =>
  buildSuite(
    "main",
    values.map((value, i) => ({
      commit: { id: `c${i}`.padEnd(7, "0"), message: `commit ${i}` },
      date: Date.UTC(2026, 0, i + 1),
      benches: value === null ? [] : [{ name: "parse", value, unit: "s" }],
    })),
    suiteSettings(settings, "main"),
    settings.threshold,
  );

// Twenty runs of one benchmark that regresses by 30% at run 12.
const suite = suiteOf(Array.from({ length: 20 }, (_, i) => (i >= 12 ? 1.3 : 1)));

/**
 * @param {string} query
 * @param {import("../site/benchtrail/core/history.js").Suite} [from]
 * @returns {import("../site/benchtrail/core/chart-option.js").Plot}
 */
function plot(query, from = suite) {
  const link = parseLink(query);
  const view = buildView([from], link);
  return {
    view,
    axis: link.axis,
    scale: link.scale,
    smoothing: 0,
    zoom: { start: 0, end: 100 },
    window: () => ({ first: 0, last: view.runs.length - 1 }),
    theme: THEME,
    smoothCache: new Map(),
  };
}

test("a value axis snaps to a round step around the values in the zoom window", () => {
  /** @param {{ min: number | null, max: number | null, interval: number | null }} range */
  const rounded = (range) => [range.min, range.max, range.interval].map((x) => (x === null ? null : Number(x.toFixed(9))));
  // Values from 1 to 1.3 get a step of 0.1, with a little room either side.
  assert.deepEqual(rounded(yRange({ first: 0, last: 2 }, [[1, 1.3, 1.1]], false)), [0.9, 1.4, 0.1]);
  // Only the runs inside the window count; a single value gets a tenth of itself as its span.
  assert.deepEqual(rounded(yRange({ first: 2, last: 2 }, [[1, 1.3, 5]], false)), [4.8, 5.2, 0.2]);
  // A log axis snaps to 1, 2, or 5 times a power of ten.
  assert.deepEqual(yRange({ first: 0, last: 1 }, [[3, 700]], true), { min: 2, max: 1000, interval: null });
  // Without values the chart picks its own range.
  assert.deepEqual(yRange({ first: 0, last: 1 }, [[null, null]], false), { min: null, max: null, interval: null });
});

test("the change scale plots each line relative to its first value in range", () => {
  const { option, unitLabel } = lineOption(plot("?values=change"), suite.sections[0].metrics[0], buildView([suite], parseLink("")).lines, false);
  const [{ data }] = /** @type {{ data: Array<[string, number]> }[]} */ (option.series);
  assert.deepEqual(data[0], ["r0", 0]);
  assert.ok(Math.abs(data[19][1] - 30) < 1e-9);
  assert.match(unitLabel, /^% since /);
});

test("a line draws every value, also one whose neighbouring runs did not record it", () => {
  // What ECharts draws in the line's color, as wide as a chart beside another, for runs of which
  // those that `recorded` names have a value.
  const drawn = (/** @type {number} */ runs, /** @type {(i: number) => boolean} */ recorded) => {
    const sparse = suiteOf(Array.from({ length: runs }, (_, i) => (recorded(i) ? 1 + (i % 7) / 100 : null)));
    const shared = plot("?runs=all", sparse);
    const { option } = lineOption(shared, sparse.sections[0].metrics[0], shared.view.lines, false);
    const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width: 536, height: 300 });
    chart.setOption(/** @type {any} */ (option));
    const paths = [...chart.renderToSVGString().matchAll(/<path d="([^"]*)"[^>]*"#07f"/g)].map(([, d]) => d);
    chart.dispose();
    const dots = paths.filter((d) => d.includes("A"));
    return { segments: paths.flatMap((d) => (dots.includes(d) ? [] : (d.match(/L/g) ?? []))).length, dots: dots.length };
  };
  // Every fourth of 50 runs: one line through all values, with a dot at each.
  assert.deepEqual(
    drawn(50, (i) => i % 4 === 0),
    { segments: 12, dots: 13 },
  );
  // A value at the newest run alone has no line, so its dot is all there is to see.
  assert.deepEqual(
    drawn(50, (i) => i === 49),
    { segments: 0, dots: 1 },
  );
  // Every tenth of 1200 runs: too many for dots, and none is lost in the long history.
  assert.deepEqual(
    drawn(1200, (i) => i % 10 === 0),
    { segments: 119, dots: 0 },
  );
});

test("ticks of small changes never read the same", () => {
  const shared = plot("?values=change");
  const { option, scale } = lineOption(shared, suite.sections[0].metrics[0], shared.view.lines, false);
  scale.interval = 0.05;
  const label = /** @type {any} */ (option).yAxis.axisLabel.formatter;
  assert.deepEqual([-0.1, -0.05, 0, 0.05, 0.1].map(label), ["−0.10%", "−0.05%", "0.00%", "+0.05%", "+0.10%"]);
});

test("the trail stands a bar at each run that shifted, and a tick at every other judged run", () => {
  const option = trailOption(plot(""), 600);
  const [worse, , , ticks] = /** @type {{ data: Array<number | null> }[]} */ (option.series);
  // The regression at run 12 stands one line tall; runs judged without a shift get a short tick.
  assert.equal(worse.data[12], 1);
  assert.equal(worse.data[10], null);
  assert.ok((ticks.data[10] ?? 0) > 0);
  // Runs before a baseline fills, from the start or after the shift, have no judgement.
  assert.equal(ticks.data[3], null);
  assert.equal(ticks.data[14], null);
});

test("a sparkline spans at least the change threshold, so jitter below it stays nearly flat", () => {
  // Values that move 0.2% get a range of 5% around their middle, so they fill a twenty-fifth of it.
  const jitter = sparkRange([1000, 1002, 1000, null, 1001], 0.05);
  assert.ok(Math.abs(jitter.lo - 975.975) < 1e-9 && Math.abs(jitter.hi - 1026.025) < 1e-9);
  // A 15% step is wider than the threshold and keeps its own range.
  assert.deepEqual(sparkRange([100, 100, 115], 0.05), { lo: 100, hi: 115 });
  // Values around zero have no relative size, and a flat line keeps an empty range.
  assert.deepEqual(sparkRange([-1, 1], 0.05), { lo: -1, hi: 1 });
  assert.deepEqual(sparkRange([0, 0], 0.05), { lo: 0, hi: 0 });
});
