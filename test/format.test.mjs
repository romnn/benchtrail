// Checks how values, units, and changes read, through the page's own formatting module.

import assert from "node:assert/strict";
import { test } from "node:test";
import { changeParts, displayUnit, formatTick, formatValue, headingNote } from "../site/benchtrail/core/format.js";
import { parseUnit, unitFactor } from "../site/benchtrail/core/units.js";

test("units in one family convert into each other, and others stay as recorded", () => {
  assert.equal(unitFactor("ms", "s"), 1e-3);
  assert.equal(unitFactor("MiB", "KiB"), 1024);
  assert.equal(unitFactor("ops/s", "ops/s"), 1);
  // Sizes convert between IEC and SI steps.
  assert.equal(unitFactor("MB", "B"), 1e6);
  assert.equal(unitFactor("MiB", "kB"), 1048.576);
  assert.equal(unitFactor("pts", "s"), null);
  assert.equal(unitFactor("ns/op", "ms"), null);

  // An alias and a rate tail are kept apart from the unit's step.
  const { family, size, tail } = parseUnit("us/iter");
  assert.deepEqual({ family, size, tail }, { family: "time", size: 1e-6, tail: "/iter" });
  assert.equal(parseUnit("widgets"), null);
});

test("a value reads in the step that keeps it at one or more", () => {
  const recorded = (unit) => ({ unit, fixedUnit: false });
  assert.deepEqual(displayUnit(recorded("s"), 0.0042), { label: "ms", factor: 1e3 });
  // Times stay in seconds up to ten minutes.
  assert.equal(displayUnit(recorded("s"), 300).label, "s");
  assert.equal(displayUnit(recorded("s"), 900).label, "min");
  // Bare bytes read in IEC steps, and SI sizes stay in SI steps.
  assert.equal(formatValue(1536, recorded("B")), "1.50 KiB");
  assert.equal(formatValue(1536, recorded("MB")), "1.54 GB");
});

test("a small value keeps three significant digits", () => {
  const read = (/** @type {number} */ value) => formatValue(value, { unit: "loss", fixedUnit: false });
  assert.equal(read(0.0004), "0.000400 loss");
  assert.equal(read(-0.05), "-0.0500 loss");
  assert.equal(read(0.518), "0.518 loss");
  assert.equal(read(0), "0.00 loss");
  // Larger values show their whole part.
  assert.equal(read(12.345), "12.3 loss");
  assert.equal(read(1234.5), "1,235 loss");
});

test("a heading names the unit and which way is better, leaving out a unit that repeats the name", () => {
  assert.equal(headingNote({ label: "Wall time", direction: "lower" }, "ms"), "ms, lower is better");
  // A unit equal to the name, whatever its case, would read twice.
  assert.equal(headingNote({ label: "Instructions", direction: "lower" }, "instructions"), "lower is better");
  assert.equal(headingNote({ label: "Throughput", direction: "unknown" }, "ops/s"), "ops/s, direction unknown");
});

test("neighbouring ticks never read the same", () => {
  // A step of 0.05 needs two decimals, so 45.80 and 45.85 stay distinct.
  assert.notEqual(formatTick(45.8, 0.05), formatTick(45.85, 0.05));
});

test("a change reads with its sign, and only a judged change gets an arrow", () => {
  assert.deepEqual(changeParts(0.123, "worse"), { text: "+12%", arrow: "up", label: "regression" });
  assert.deepEqual(changeParts(-0.004, "noise"), { text: "−0.4%", arrow: null, label: "within noise" });
  assert.equal(changeParts(null, "none").text, "–");
  assert.equal(changeParts(Infinity, "worse").text, "–");
});
