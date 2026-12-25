# Changelog

## Unreleased

- **Breaking: the Pages workflow's `page_url` output is the dashboard's address.** It was the site's
  root, which is a 404 unless `path` is `.`, and so was the deployment's link on GitHub. A caller
  that appended the dashboard's directory to `page_url` uses it as it is now.

- **A Go benchmark with several metrics has one line per unit.** The entry github-action-benchmark
  adds for its older versions, with the rest of the output line as its unit, no longer gets a chart
  for every combination of values.

- **Breaking: `scripts/suites.mjs --merge` refuses to move entries under a run of another tool.** A
  run's tool can decide which way its benchmarks are better, so such a merge could reverse them.

- **A merge keeps re-runs of a commit separate.** The second one joined the first and its values
  were lost from the page.

- **A rate per any unit of time, such as `ops/ms`, reads as higher is better.** Only rates per
  second did, so JMH throughput in other units showed slowdowns as improvements.

- **Charts and sparklines draw every value in range.** A value whose neighboring runs had none was
  left out, which hid most of a `splitEnvironment` split and every benchmark that runs less often
  than the others. A line now joins its own values across those runs.

- **A regression or improvement always shows the change that was judged.** The readout and the run
  list showed the change against the previous run beside the verdict, which could point the other way.

- **A metric's `unit` setting fixes the unit it is shown in.** It changed nothing before. Sizes
  convert between `KiB` and `kB` steps, and a unit the metric cannot be shown in is reported.

- **A change three to seven runs after another one is marked.** A regression reverted that soon had
  no improvement after it, and a second regression was missing. Such a change is marked once eight
  values have been recorded from it on.

- **A link keeps showing the run and window it names.** Once they were older than the shown range,
  50 runs by default, the page opened on the newest run and dropped them from the address. The range
  now widens to hold them.

- **Shortened labels keep numbers whole.** Values such as `load 0.5` and `load 0.75` read as `0.5`
  and `0.75` rather than `5` and `75`.

- **Small values keep three significant digits.** A loss of 0.0004 read as `0.000`, and the ticks of
  small changes repeated the same label.

- **The "All runs" page lists and searches every run.** It listed only the runs in the range.

## v0.5.5

- **Benchmarks that share a label are told apart by the values that differ between them.** The
  series of a `splitEnvironment` split read as `module compile (wasm) (EPYC 7763)` rather than
  all with the same recorded name.

- **A Movers sparkline fills its height only when its line moved by at least the threshold.**
  Sub-percent jitter draws nearly flat instead of as a full-height zigzag.

- **A chart's heading no longer repeats a unit that equals the metric's name.** "Instructions"
  reads "lower is better" rather than "instructions, lower is better".

## v0.5.4

- **A metric's `"stable": false` setting keeps its changes out of the verdicts.** The trail, the
  Changes list, the run bar's counts and the Movers table count only stable metrics, and a page
  without one shows its charts alone.

- **A long value, such as a count of instructions, no longer runs into the column beside it.** The
  readout's and the movers table's number columns are as wide as their widest value.

## v0.5.3

- **The Pages workflow retries a deploy that cannot find its artifact yet.** It waits 30 seconds
  and deploys once more, since the artifact service can list a fresh upload a few seconds late.

## v0.5.2

- **A failed Pages deploy can be re-run.** Each attempt uploads its site under a name of its own.

## v0.5.1

- **Environment splits apply only to metrics that record them.** A metric that never records a
  `splitEnvironment` name leaves it out of its filters, colors and labels.
- **`scripts/suites.mjs --remove-environment METRIC=KEY` removes an environment key from a
  metric's recorded entries.**

## v0.5.0

- **Breaking: the page shows the newest 50 runs by default.** A `range` setting picks 30, 50, 100
  or `"all"`, and a link keeps another choice as `?runs=`.
- **A `lineLabel` setting names the lines inside a chart.**
- **A metric's settings take an `order` and their own `splitEnvironment` and
  `ignoreEnvironment`.**
- **The page shows at most two charts side by side.**
- **`scripts/suites.mjs` folds one suite of a recorded history into another, or drops a suite.**

## v0.4.0

- **A `splitEnvironment` setting splits benchmarks into one series per value of an environment
  name.** Each value has its own history and change detection.

## v0.3.0

- **Breaking: the action and the Pages workflow read the history from its storage branch.** They
  need no checkout of that branch, and the Pages workflow deploys only the dashboard.
- **A `links` setting shows the project's links in the heading row.**
- **The action reads a missing branch as missing history and retries dropped downloads and rate
  limits.**

## v0.2.0

- **Breaking: the page reads its settings from `benchtrail.json` beside it.** Replacing the page on
  an upgrade leaves them alone.
- **`romnn/benchtrail` is a GitHub Action that installs the dashboard into the history's
  directory.**
- **A reusable Pages workflow deploys a history to GitHub Pages.**
- **The page shows the settings' problems when it has nothing to draw.**

## v0.1.0

- **A static dashboard for github-action-benchmark histories.** It reads benchmarks as typed
  dimensions, leads with changes, and adds smoothing, synced zoom, and pages of their own for the
  run list and each chart.
