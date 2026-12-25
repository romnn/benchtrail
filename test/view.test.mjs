// Checks what a link selects from a suite: lines and their ownership, filters, the pivot, the
// rules that settle a link against the data, and the tallies and movers drawn from the view.

import assert from "node:assert/strict";
import { test } from "node:test";
import { readConfig, suiteSettings } from "../site/benchtrail/core/config.js";
import { buildSuite } from "../site/benchtrail/core/history.js";
import { formatLink, parseLink } from "../site/benchtrail/core/link.js";
import { buildView, chartId, chartScope, rankMovers, settle } from "../site/benchtrail/core/view.js";

/**
 * A typed entry as a custom github-action-benchmark tool records it.
 * @param {string} name
 * @param {number | null} value
 * @param {Record<string, unknown>} payload
 */
function entry(name, value, payload) {
  return { name, value, unit: "s", extra: JSON.stringify({ benchtrail: { version: 1, metric: { id: "time" }, ...payload } }) };
}

/**
 * Suites from one list of runs per suite, each run a list of entries.
 * @param {Record<string, unknown[][]>} bySuite
 * @param {Record<string, unknown>} [config] the settings, as `benchtrail.json` holds them
 */
function suites(bySuite, config = {}) {
  const settings = readConfig(config);
  return Object.entries(bySuite).map(([name, runs]) =>
    buildSuite(
      name,
      runs.map((entries, i) => ({ commit: { id: `c${i}`.padEnd(7, "0"), message: `commit ${i}` }, date: Date.UTC(2026, 0, i + 1), benches: entries })),
      suiteSettings(settings, name),
      settings.threshold,
    ),
  );
}

// Twelve runs of two documents, where `b` regresses by 30% from run 8 on.
const DOCS = suites({
  main: Array.from({ length: 12 }, (_, i) => [
    entry("a", 100 + (i % 2), { dimensions: { doc: "a" } }),
    entry("b", i >= 8 ? 130 : 100, { dimensions: { doc: "b" } }),
  ]),
  other: [[entry("x", 1, { dimensions: { os: "linux" } })]],
});

test("a line answers only for the runs its trace owns", () => {
  // One benchmark id whose dimension changes at run 2 becomes two lines of one history.
  const s = suites({ main: [0, 1, 2, 3].map((i) => [entry("p", 10 + i, { benchmarkId: "p", dimensions: { threads: i < 2 ? 1 : 2 } })]) });
  const view = buildView(s, parseLink(""));
  const [one, two] = view.lines;
  assert.deepEqual(
    [0, 1, 2, 3].map((i) => one.value(i)),
    [10, 11, null, null],
  );
  assert.deepEqual(
    [0, 1, 2, 3].map((i) => two.value(i)),
    [null, null, 12, 13],
  );
  // The change into the second trace is not compared across the boundary.
  assert.equal(two.change(2), null);
  assert.deepEqual(two.boundary(2), ["threads 1 → 2"]);
});

test("filters and the range select the lines and runs in view", () => {
  const view = buildView(DOCS, parseLink("?doc=b&runs=30"));
  assert.deepEqual(
    view.lines.map((line) => line.label),
    ["b"],
  );
  assert.equal(view.runs.length, 12);
  // A filter that keeps nothing leaves no lines rather than all of them.
  assert.equal(buildView(DOCS, parseLink("?doc=~")).lines.length, 0);
});

test("the tallies count judged values and collect shifts at their run", () => {
  const view = buildView(DOCS, parseLink(""));
  const step = view.runs[8];
  assert.deepEqual(view.counts(step), { worse: 1, better: 0, moved: 0, measured: 2 });
  assert.deepEqual(
    view.moves(step).map((move) => [move.line.label, move.kind]),
    [["b", "worse"]],
  );
});

test("a run that started a shift reads with the shift's own change", () => {
  // An outlier sits right before the regression, so the previous value is higher than the new level.
  const values = [100, 100, 100, 100, 100, 100, 100, 150, 120, 120, 120];
  const [line] = buildView(suites({ main: values.map((value) => [entry("a", value, {})]) }), parseLink("")).lines;
  assert.equal(line.judgement(8), "worse");
  assert.ok(Math.abs((line.change(8) ?? 0) - 0.2) < 1e-9);
  // Every other run keeps its change against the previous one.
  assert.equal(line.judgement(9), "unjudged");
  assert.equal(line.change(9), 0);
});

test("movers rank a line by its net change within its latest segment", () => {
  const view = buildView(DOCS, parseLink(""));
  const [first, second] = rankMovers(view.lines, view.runs, 0.05);
  assert.equal(first.line.label, "b");
  assert.equal(first.kind, "worse");
  assert.ok(Math.abs((first.net ?? 0) - 0.3) < 1e-9);
  assert.equal(second.kind, "noise");
});

test("only stable metrics count in the tallies and the movers, while every metric keeps its lines", () => {
  // Both metrics regress by 30% at run 8; wall time is marked unstable.
  const metric = (id, i) => entry(id, i >= 8 ? 130 : 100, { metric: { id }, dimensions: { doc: "a" } });
  const runs = Array.from({ length: 12 }, (_, i) => [metric("instructions", i), metric("wall", i)]);
  const view = buildView(suites({ main: runs }, { metrics: { wall: { stable: false } } }), parseLink(""));
  assert.deepEqual(
    view.lines.map((line) => line.metric.id),
    ["instructions", "wall"],
  );
  assert.deepEqual(
    view.judged.map((line) => line.metric.id),
    ["instructions"],
  );
  // The unstable metric's own regression is neither counted nor listed at its run.
  const step = view.runs[8];
  assert.deepEqual(view.counts(step), { worse: 1, better: 0, moved: 0, measured: 1 });
  assert.deepEqual(
    view.moves(step).map((move) => move.line.metric.id),
    ["instructions"],
  );

  // With every metric unstable, nothing is judged and no run counts a change.
  const none = buildView(suites({ main: runs }, { metrics: { instructions: { stable: false }, wall: { stable: false } } }), parseLink(""));
  assert.equal(none.lines.length, 2);
  assert.equal(none.judged.length, 0);
  assert.deepEqual(none.counts(none.runs[8]), { worse: 0, better: 0, moved: 0, measured: 0 });
});

test("settling a link leaves out what follows from the data", () => {
  const settled = (/** @type {string} */ query) => formatLink(settle(DOCS, parseLink(query)));
  // The first suite stays implicit, and an unknown one falls back to it.
  assert.equal(settled("?suite=main"), "");
  assert.equal(settled("?suite=nope"), "");
  assert.equal(settled("?suite=other"), "suite=other");
  // A filter on a dimension the section lacks is dropped; an explicit list stays as written.
  assert.equal(settled("?os=linux&doc=a,b"), "doc=a,b");
  // A run the history lacks follows the newest; a window covering the range is dropped.
  assert.equal(settled("?run=nope"), "");
  assert.equal(settled(`?from=${DOCS[0].runs[0].key}&to=${DOCS[0].runs[11].key}`), "");
  assert.equal(settled(`?to=${DOCS[0].runs[5].key}`), `from=${DOCS[0].runs[0].key}&to=${DOCS[0].runs[5].key}`);
  // A color choice the pivot cannot honor is dropped.
  assert.equal(settled("?color=nope"), "");
});

// Two documents at two thread counts, where the documents color the lines and the thread counts
// split the charts.
const SPLIT = suites({
  main: Array.from({ length: 4 }, () => ["a", "b"].flatMap((doc) => [1, 2].map((threads) => entry(`${doc}${threads}`, 100, { dimensions: { doc, threads } })))),
  other: [[entry("x", 1, { dimensions: { os: "linux" } })]],
});
const COLORED = "color=doc&dash=~";

test("a chart id names a chart by its metric and the values that split it, and reads back", () => {
  const view = buildView(SPLIT, parseLink(`?${COLORED}`));
  const line = view.lines[0];
  assert.deepEqual(view.pivot.facet, ["threads"]);
  assert.equal(chartId(line.metric, view.pivot.facet, line.dims), "time:threads=1");
  // Escaped parts read back as written, and a part without a value matches no value.
  const scope = chartScope({ ...parseLink(""), route: { kind: "chart", chart: "time%3Ax:doc=a%2Fb%3Dc/threads" } });
  assert.deepEqual(scope, {
    metric: "time:x",
    dims: new Map([
      ["doc", "a/b=c"],
      ["threads", ""],
    ]),
  });
});

test("a chart page shows the lines of its chart alone, which no longer split by what it fixes", () => {
  const view = buildView(SPLIT, parseLink(`?chart=time:threads=1&${COLORED}`));
  assert.deepEqual(
    view.lines.map((line) => line.label),
    ["a / threads 1", "b / threads 1"],
  );
  assert.deepEqual(view.pivot.facet, []);
  assert.deepEqual(view.chart?.dims, [{ key: "threads", label: "Threads", text: "1" }]);
  // Its fixed values replace the filters for them, while other filters still apply.
  assert.equal(buildView(SPLIT, parseLink(`?chart=time:threads=1&threads=2&doc=b&${COLORED}`)).lines.length, 1);
  // A chart that names fewer splitting values than the data has now matches every chart they split.
  assert.equal(new Set(buildView(SPLIT, parseLink(`?chart=time&${COLORED}`)).lines.map((line) => line.facet.token)).size, 2);
  // A chart that names a dimension the section lacks matches nothing.
  assert.equal(buildView(SPLIT, parseLink(`?chart=time:os=linux&${COLORED}`)).lines.length, 0);
});

test("lines from before an environment name the settings split by was recorded read as unknown", () => {
  const cpu = (/** @type {string | undefined} */ value) => (value === undefined ? {} : { environment: { cpu: value } });
  const s = suites(
    { main: [undefined, "x86", "arm"].map((value) => [entry("run", 1, { dimensions: { doc: "a" }, ...cpu(value) })]) },
    { splitEnvironment: ["cpu"] },
  );
  assert.deepEqual(
    buildView(s, parseLink("?color=cpu")).lines.map((line) => line.style.label),
    ["x86", "arm", "unknown cpu"],
  );
  // A chart of the runs without the name heads it as unknown, and its link spells no value as `-`.
  const chart = buildView(s, parseLink("?chart=time:cpu=-&color=~&dash=~"));
  assert.equal(chart.lines.length, 1);
  assert.deepEqual(chart.chart?.dims, [{ key: "cpu", label: "CPU", text: "unknown" }]);
});

test("a dimension that does not apply to a line neither filters it nor colors it like a value", () => {
  const run = (/** @type {string} */ cpu) => [
    entry("run", 1, { dimensions: { doc: "a" }, environment: { cpu } }),
    {
      ...entry("run", 9, { dimensions: { doc: "a" }, environment: { cpu } }),
      extra: JSON.stringify({ benchtrail: { version: 1, dimensions: { doc: "a" }, metric: { id: "count" }, environment: { cpu } } }),
    },
  ];
  const s = suites(
    { main: [run("x86"), run("arm")] },
    { splitEnvironment: ["cpu"], metrics: { count: { splitEnvironment: [], ignoreEnvironment: ["cpu"], order: 0 } } },
  );
  const view = buildView(s, parseLink("?color=cpu&cpu=x86"));
  assert.deepEqual(
    view.metrics.map((m) => m.id),
    ["count", "time"],
  );
  // Filtered to one CPU, the count stays, in the color after every CPU's, labelled without a CPU.
  assert.deepEqual(
    view.lines.map((line) => [line.metric.id, line.style.colorIndex, line.style.label]),
    [
      ["time", 0, "x86"],
      ["count", 2, "run"],
    ],
  );
});

test("a line label template names a line inside its chart, unknown where a split name is unrecorded", () => {
  const run = (/** @type {string | undefined} */ cpu) =>
    ["full", "lean"].map((profile) => entry(`run ${profile}`, 1, { dimensions: { doc: "a", profile }, ...(cpu ? { environment: { cpu } } : {}) }));
  const s = suites(
    { main: [run(undefined), run("x86")] },
    { splitEnvironment: ["cpu"], lineLabel: "{{profile}} ({{cpu}})", colorBy: "cpu", dashBy: "profile" },
  );
  assert.deepEqual(
    buildView(s, parseLink("")).lines.map((line) => line.style.label),
    ["full (x86)", "lean (x86)", "full (unknown)", "lean (unknown)"],
  );
  // A template naming what a line lacks gives way to its color and dash values.
  const other = suites({ main: [run("x86")] }, { lineLabel: "{{threads}}" });
  assert.deepEqual(
    buildView(other, parseLink("")).lines.map((line) => line.style.label),
    ["full", "lean"],
  );
});

test("the page shows the configured range of newest runs, the last 50 by default, and a link widens it", () => {
  const runs = Array.from({ length: 60 }, (_, i) => [entry("a", 100 + i, { dimensions: { doc: "a" } })]);
  const byDefault = suites({ main: runs });
  assert.equal(buildView(byDefault, parseLink("")).runs.length, 50);
  assert.equal(buildView(byDefault, parseLink("")).runs[0].index, 10);
  assert.equal(buildView(byDefault, parseLink("?runs=all")).runs.length, 60);
  assert.equal(buildView(byDefault, parseLink("?runs=30")).runs.length, 30);
  // Picking the configured range reads as no choice, so the link stays short; any other stays.
  assert.equal(formatLink(settle(byDefault, parseLink("?runs=50"))), "");
  assert.equal(formatLink(settle(byDefault, parseLink("?runs=all"))), "runs=all");

  const everything = suites({ main: runs }, { range: "all" });
  assert.equal(buildView(everything, parseLink("")).runs.length, 60);
  assert.equal(buildView(everything, parseLink("?runs=50")).runs.length, 50);
  assert.equal(formatLink(settle(everything, parseLink("?runs=50"))), "runs=50");
});

test("a link keeps showing the run and window it names, however many runs were recorded since", () => {
  const s = suites({ main: Array.from({ length: 200 }, () => [entry("a", 100, { dimensions: { doc: "a" } })]) });
  const settled = (/** @type {string} */ query) => formatLink(settle(s, parseLink(query)));
  const key = (/** @type {number} */ i) => s[0].runs[i].key;
  // The range widens to the smallest one that holds the oldest run named.
  assert.equal(settled(`?run=${key(170)}`), `run=${key(170)}`);
  assert.equal(settled(`?run=${key(120)}`), `runs=100&run=${key(120)}`);
  assert.equal(settled(`?runs=30&run=${key(60)}`), `runs=all&run=${key(60)}`);
  assert.equal(settled(`?from=${key(90)}&to=${key(180)}`), `runs=all&from=${key(90)}&to=${key(180)}`);
  const view = buildView(s, settle(s, parseLink(`?run=${key(60)}`)));
  assert.equal(view.runs[view.selected].index, 60);
});

test("the run list's page has every run, while the charts keep to the range", () => {
  const s = suites({ main: Array.from({ length: 200 }, (_, i) => [entry("a", 100 + i, { dimensions: { doc: "a" } })]) });
  const listed = buildView(s, parseLink("?page=runs"));
  assert.equal(listed.runs.length, 200);
  assert.equal(listed.lines[0].value(0), 100);
  assert.equal(listed.lines[0].points.length, 200);
  assert.equal(buildView(s, parseLink("")).runs.length, 50);
});

test("a chart page names its suite and section, since its chart belongs to them", () => {
  assert.equal(formatLink(settle(SPLIT, parseLink("?chart=time"))), "chart=time&suite=main&section=doc,threads");
  assert.equal(formatLink(settle(SPLIT, parseLink("?page=runs&suite=main"))), "page=runs");
});

test("a chart page whose suite or section is gone shows nothing and keeps its link", () => {
  for (const query of ["?chart=time&suite=gone", "?chart=time&suite=main&section=gone"]) {
    // Another suite or section with the same metric would chart something the link never named.
    assert.equal(buildView(SPLIT, parseLink(query)).lines.length, 0);
    assert.equal(buildView(SPLIT, parseLink(query)).chart?.metric, null);
    assert.equal(formatLink(settle(SPLIT, parseLink(query))), query.slice(1));
  }
  // The overview falls back to the first suite instead, where it still finds the section it names.
  assert.equal(formatLink(settle(SPLIT, parseLink("?suite=gone"))), "");
  const sectioned = suites({ main: [[entry("a", 1, { dimensions: { doc: "a" } }), entry("b", 1, { dimensions: { os: "linux" } })]] });
  assert.equal(formatLink(settle(sectioned, parseLink("?suite=gone&section=os"))), "section=os");
});

test("metrics without CPU keep profile labels and survive CPU filters alongside split times", () => {
  const run = (cpu) =>
    ["full", "lean"].flatMap((profile) => [
      entry(`time ${profile}`, 1, { dimensions: { chart: "redis", profile }, environment: { rustc: "1", cpu } }),
      entry(`rss ${profile}`, 9, { dimensions: { chart: "redis", profile }, metric: { id: "rss" }, environment: { rustc: "1" } }),
    ]);
  const s = suites(
    { main: [run("x86"), run("arm")] },
    {
      splitEnvironment: ["cpu"],
      label: "{{chart}} / {{profile}} ({{cpu}})",
      lineLabel: "{{profile}} ({{cpu}})",
      colorBy: "cpu",
      dashBy: "profile",
    },
  );
  const labels = (query) => buildView(s, parseLink(query)).lines.map((line) => [line.metric.id, line.style.label]);
  assert.deepEqual(labels(""), [
    ["time", "full (x86)"],
    ["time", "lean (x86)"],
    ["time", "full (arm)"],
    ["time", "lean (arm)"],
    ["rss", "full"],
    ["rss", "lean"],
  ]);
  assert.deepEqual(labels("?d.cpu=arm"), [
    ["time", "full (arm)"],
    ["time", "lean (arm)"],
    ["rss", "full"],
    ["rss", "lean"],
  ]);
});
