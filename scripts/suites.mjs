// Cleans a recorded history: merges or drops suites and removes environment keys from metrics.
//
// Usage: node scripts/suites.mjs <data.js> [--merge FROM=INTO]... [--drop NAME]... [--remove-environment METRIC=KEY]...
//
// The file is rewritten in place in github-action-benchmark's layout.
// Merges run before drops, then environment removals, each in the order given.
// A missing suite fails the whole run without writing; environment removal tolerates absent keys
// and metrics, so it can be applied repeatedly to a growing history.

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

// The line github-action-benchmark writes before the history's JSON.
const PREFIX = "window.BENCHMARK_DATA = ";

/**
 * A recorded history as github-action-benchmark writes it.
 * @typedef {{ lastUpdate?: number, repoUrl?: string, entries: Record<string, Array<Record<string, any>>> }} History
 */

/**
 * One step of a cleanup.
 * @typedef {{ kind: "merge", from: string, into: string } | { kind: "drop", name: string } | { kind: "remove-environment", metric: string, key: string }} Step
 */

/**
 * Applies the steps to a history and returns the new one; the given history is not changed.
 * A merge appends each run's entries of `from` to the run of `into` that recorded the same commit
 * nearest in time, and then removes `from`.
 * Each run of `into` takes the entries of the one run closest to it, so re-runs of a commit stay
 * separate; every other run is added to `into` in date order.
 * A run's tool decides which way its entries are better, so entries never move under another tool.
 * Environment removal changes only the named key in matching version-1 typed entries.
 * @param {History} history
 * @param {readonly Step[]} steps
 * @returns {History}
 */
export function applySteps(history, steps) {
  /** @type {History} */
  const next = structuredClone(history);
  const entries = next.entries;
  const need = (/** @type {string} */ name) => {
    if (!Object.hasOwn(entries, name)) throw new Error(`the history has no suite ${JSON.stringify(name)}`);
    return entries[name];
  };
  for (const step of steps) {
    if (step.kind === "remove-environment") {
      for (const runs of Object.values(entries)) {
        for (const run of runs) {
          for (const bench of run.benches ?? []) {
            if (typeof bench.extra !== "string") continue;
            let extra;
            try {
              extra = JSON.parse(bench.extra);
            } catch {
              continue;
            }
            const typed = extra?.benchtrail;
            if (typed?.version !== 1 || typed.metric?.id !== step.metric || !Object.hasOwn(typed.environment ?? {}, step.key)) continue;
            delete typed.environment[step.key];
            bench.extra = JSON.stringify(extra);
          }
        }
      }
      continue;
    }
    if (step.kind === "drop") {
      need(step.name);
      delete entries[step.name];
      continue;
    }
    const from = need(step.from);
    const into = need(step.into);
    if (step.from === step.into) throw new Error(`cannot merge the suite ${JSON.stringify(step.from)} into itself`);
    // Pairing
    const apart = (/** @type {Record<string, any>} */ a, /** @type {Record<string, any>} */ b) => Math.abs(a.date - b.date);
    /** @type {Map<Record<string, any>, Record<string, any>>} */
    const joins = new Map();
    for (const run of from) {
      const same = into.filter((other) => other.commit?.id === run.commit?.id);
      if (!same.length) continue;
      const nearest = same.reduce((best, other) => (apart(other, run) < apart(best, run) ? other : best));
      const rival = joins.get(nearest);
      if (!rival || apart(run, nearest) < apart(rival, nearest)) joins.set(nearest, run);
    }

    // Joined runs
    for (const [target, run] of joins) {
      if (target.tool !== run.tool) {
        throw new Error(
          `cannot merge the suite ${JSON.stringify(step.from)} into ${JSON.stringify(step.into)}: commit ${run.commit?.id} was recorded by ${run.tool} and ${target.tool}`,
        );
      }
      target.benches = [...(target.benches ?? []), ...(run.benches ?? [])];
    }

    // Remaining runs
    const joined = new Set(joins.values());
    for (const run of from) {
      if (joined.has(run)) continue;
      const at = into.findIndex((other) => other.date > run.date);
      into.splice(at < 0 ? into.length : at, 0, run);
    }
    delete entries[step.from];
  }
  return next;
}

/**
 * Reads the steps from the command line's arguments after the file.
 * @param {readonly string[]} args
 * @returns {Step[]}
 */
export function readSteps(args) {
  /** @type {Step[]} */
  const merges = [];
  /** @type {Step[]} */
  const drops = [];
  /** @type {Step[]} */
  const removals = [];
  for (let i = 0; i < args.length; i += 2) {
    const [flag, value] = [args[i], args[i + 1]];
    if (value === undefined) throw new Error(`${flag} needs a value`);
    if (flag === "--drop") drops.push({ kind: "drop", name: value });
    else if (flag === "--merge") {
      const at = value.indexOf("=");
      if (at <= 0 || at === value.length - 1) throw new Error(`--merge needs FROM=INTO, not ${JSON.stringify(value)}`);
      merges.push({ kind: "merge", from: value.slice(0, at), into: value.slice(at + 1) });
    } else if (flag === "--remove-environment") {
      const at = value.indexOf("=");
      if (at <= 0 || at === value.length - 1) throw new Error(`--remove-environment needs METRIC=KEY, not ${JSON.stringify(value)}`);
      removals.push({ kind: "remove-environment", metric: value.slice(0, at), key: value.slice(at + 1) });
    } else throw new Error(`unknown option ${flag}`);
  }
  return [...merges, ...drops, ...removals];
}

/**
 * Reads a `data.js` the way the page does: as a script that assigns `window.BENCHMARK_DATA`.
 * @param {string} text
 * @returns {History}
 */
export function parseHistory(text) {
  /** @type {{ BENCHMARK_DATA?: History }} */
  const window = {};
  runInNewContext(text, { window });
  if (!window.BENCHMARK_DATA || typeof window.BENCHMARK_DATA.entries !== "object") throw new Error("the file holds no benchmark history");
  return window.BENCHMARK_DATA;
}

/**
 * @param {History} history
 * @returns {string}
 */
export function formatHistory(history) {
  return `${PREFIX}${JSON.stringify(history, null, 2)}`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [file, ...args] = process.argv.slice(2);
  if (!file) {
    console.error("usage: node scripts/suites.mjs <data.js> [--merge FROM=INTO]... [--drop NAME]... [--remove-environment METRIC=KEY]...");
    process.exit(2);
  }
  try {
    const history = applySteps(parseHistory(readFileSync(file, "utf8")), readSteps(args));
    writeFileSync(file, formatHistory(history));
    for (const [name, runs] of Object.entries(history.entries)) console.log(`${name}: ${runs.length} runs`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
