// Units as recorded: which family a unit belongs to and how it converts within that family.
// Metrics are keyed by unit family, so these rules decide which values can share an axis.

// The scales units are written in, smallest step first, as [label, size in the family's base unit].
// Two scales of one family convert into each other, and a value reads in the steps of the scale it
// was recorded in; bare bytes are on both and read in the first.
/** @type {Array<{ family: string, steps: Array<[string, number]> }>} */
const SCALES = [
  {
    family: "time",
    steps: [
      ["ns", 1e-9],
      ["µs", 1e-6],
      ["ms", 1e-3],
      ["s", 1],
      ["min", 60],
      ["h", 3600],
    ],
  },
  {
    family: "size",
    steps: [
      ["B", 1],
      ["KiB", 2 ** 10],
      ["MiB", 2 ** 20],
      ["GiB", 2 ** 30],
      ["TiB", 2 ** 40],
    ],
  },
  {
    family: "size",
    steps: [
      ["B", 1],
      ["kB", 1e3],
      ["MB", 1e6],
      ["GB", 1e9],
      ["TB", 1e12],
    ],
  },
];

/** @type {Record<string, string>} */
const UNIT_ALIASES = { us: "µs", μs: "µs", sec: "s", secs: "s", second: "s", seconds: "s", bytes: "B", byte: "B", KB: "kB", kb: "kB" };

/** @type {Record<string, string>} */
export const FAMILY_LABELS = { time: "Time", size: "Size" };

/**
 * A unit's family, the steps of its scale, the size of its own step in the family's base unit, and
 * any rate or other tail, such as the `/iter` of `ns/iter`; null for a unit outside every family.
 * @typedef {{ family: string, steps: Array<[string, number]>, size: number, tail: string }} ParsedUnit
 */

/**
 * @param {string | null | undefined} unit
 * @returns {ParsedUnit | null}
 */
export function parseUnit(unit) {
  const match = /^\s*([^\s/]+)\s*(.*)$/.exec(unit ?? "");
  if (!match) return null;
  const head = UNIT_ALIASES[match[1]] ?? match[1];
  for (const { family, steps } of SCALES) {
    const step = steps.find(([label]) => label === head);
    if (step) return { family, steps, size: step[1], tail: match[2] };
  }
  return null;
}

// The factor that converts a value recorded in `from` into `to`, or null when the units do not
// convert into each other.
/**
 * @param {string} from
 * @param {string} to
 * @returns {number | null}
 */
export function unitFactor(from, to) {
  if (from === to) return 1;
  const a = parseUnit(from);
  const b = parseUnit(to);
  return a && b && a.family === b.family && a.tail === b.tail ? a.size / b.size : null;
}

// Whether a unit counts something per unit of time, such as `MB/s` or `ops/ms`.
/** @param {string} unit */
export function isRate(unit) {
  const slash = unit.lastIndexOf("/");
  return slash >= 0 && parseUnit(unit.slice(slash + 1).toLowerCase())?.family === "time";
}
