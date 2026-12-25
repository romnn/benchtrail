<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.png" />
  <img alt="benchtrail showing a sample benchmark history" src="docs/hero.png" />
</picture>

# benchtrail

benchtrail is a static dashboard for the benchmark history that
[github-action-benchmark](https://github.com/benchmark-action/github-action-benchmark) commits to a
project's GitHub Pages branch.
It reads the action's `data.js` as is, splits each benchmark into named dimensions and metrics, and
marks the runs where a value regressed or improved.

The page needs no build step and no server code: its files and the history sit side by side.
ECharts loads from jsDelivr.

## Use it

github-action-benchmark records the history as `data.js` in its `benchmark-data-dir-path`
(`dev/bench` by default) on its `gh-pages-branch` (`gh-pages` by default).
With GitHub Actions, that branch is only where the history is stored: benchtrail reads the history
from it and installs the dashboard into the site a workflow deploys.

### A site of its own

benchtrail's Pages workflow deploys the dashboard as a GitHub Pages site, which must be set to
publish from Actions.
Call it from a job that runs after the benchmarks:

```yaml
deploy:
  needs: benchmark
  permissions:
    contents: read
    pages: write
    id-token: write
  uses: romnn/benchtrail/.github/workflows/pages.yaml@v0.5.5
  with:
    benchmark-data-dir-path: dev/bench
    settings: |
      { "title": "My project benchmarks" }
```

| Input                     | Default     | Meaning                                                                                    |
| ------------------------- | ----------- | ------------------------------------------------------------------------------------------ |
| `gh-pages-branch`         | `gh-pages`  | The branch github-action-benchmark records the history on.                                 |
| `benchmark-data-dir-path` | `dev/bench` | The history's directory on that branch.                                                    |
| `path`                    |             | Where the dashboard sits in the site, such as `bench`, or `.`; the history's directory by default. |
| `settings`                |             | The [settings](#settings) as a JSON object.                                                |
| `allow-missing-history`   | `false`     | Whether to deploy before the branch holds a history, rather than failing.                  |

The deployment's link and the workflow's `page_url` output open the dashboard, wherever `path` puts
it.

Deploys run one at a time in the `benchtrail-pages` concurrency group, so the calling workflow must
not hold that group itself.

### Beside documentation

A repository has one Pages site, so a site that also holds documentation deploys the dashboard
from its own build, with the benchtrail action.
For a Hugo site in `docs/`, the action installs the dashboard into Hugo's output after the build,
since a build may clean that directory:

```yaml
# .github/workflows/pages.yaml
name: pages
on:
  push:
    branches: [main]
    paths: ["docs/**", ".github/workflows/pages.yaml"]
  workflow_dispatch: {}
  workflow_call: {}

jobs:
  deploy:
    runs-on: ubuntu-latest
    # One deploy at a time, from checkout to publication, so an older run never publishes last.
    concurrency:
      group: site
      cancel-in-progress: false
    permissions:
      contents: read
      pages: write
      id-token: write
    environment:
      name: github-pages
      url: ${{ steps.deploy.outputs.page_url || steps.retry-deploy.outputs.page_url }}
    steps:
      # The site as main holds it now, whichever run asked for the deploy.
      - uses: actions/checkout@v7
        with:
          ref: main
      # Hugo, and Go for its modules, as the repository's mise.toml pins them.
      - uses: jdx/mise-action@v4
      - id: pages
        uses: actions/configure-pages@v6
      - name: Build the documentation
        run: hugo --minify --source docs --baseURL "${{ steps.pages.outputs.base_url }}/"
      - uses: romnn/benchtrail@v0.5.5
        with:
          path: docs/public/bench
          benchmark-data-dir-path: dev/bench
          settings: |
            {
              "title": "My project benchmarks",
              "links": [{ "label": "Documentation", "url": "../" }]
            }
      # Named per attempt, so a failed deploy can be re-run.
      - uses: actions/upload-pages-artifact@v5
        with:
          path: docs/public
          name: github-pages-${{ github.run_attempt }}
      # The artifact service can list a fresh upload a few seconds late, so a deploy that finds no
      # artifact waits and tries once more.
      - id: deploy
        continue-on-error: true
        uses: actions/deploy-pages@v5
        with:
          artifact_name: github-pages-${{ github.run_attempt }}
      - if: steps.deploy.outcome == 'failure'
        run: sleep 30
      - id: retry-deploy
        if: steps.deploy.outcome == 'failure'
        uses: actions/deploy-pages@v5
        with:
          artifact_name: github-pages-${{ github.run_attempt }}
```

The benchmark workflow then deploys the site after each run it records, so the dashboard shows the
new history:

```yaml
deploy:
  needs: benchmark
  permissions:
    contents: read
    pages: write
    id-token: write
  uses: ./.github/workflows/pages.yaml
```

A menu entry links the documentation to the dashboard.
Hugo prefixes an absolute menu address with the site's base path, so `/bench/` works on a project
site:

```toml
[[menu.after]]
name = "Benchmarks"
url = "/bench/"
```

| Input                     | Default                | Meaning                                                                                       |
| ------------------------- | ---------------------- | --------------------------------------------------------------------------------------------- |
| `path`                    |                        | The directory to install the dashboard into. Its files and the history are replaced there; any other file stays. |
| `settings`                |                        | The [settings](#settings) as a JSON object, written to `benchtrail.json`. Without it, the directory keeps its own. |
| `gh-pages-branch`         | `gh-pages`             | The branch github-action-benchmark records the history on.                                    |
| `benchmark-data-dir-path` | `dev/bench`            | The history's directory on that branch.                                                       |
| `allow-missing-history`   | `false`                | Whether to install before the branch holds a history, rather than failing.                    |
| `fetch-history`           | `true`                 | With `false`, the dashboard shows the `data.js` the directory already holds.                  |
| `repository`              | the current repository | The repository that holds the branch, as `owner/name`.                                        |
| `token`                   | `github.token`         | A token that can read that repository's contents.                                             |

The action reads the history through the GitHub REST API at the branch's latest commit, so the job
needs no checkout of the branch, only `contents: read`.
Settings that break a rule fail the step before anything is written, and so does a history that
cannot be read.
Pin an exact release: before 1.0, a minor release may change the settings or the inputs.
Dependabot or Renovate can keep the pin current.

### By hand

When the Pages branch is served as it is, put benchtrail's files beside the history there:

```sh
git switch gh-pages
curl -fsSL -o /tmp/benchtrail.zip https://github.com/romnn/benchtrail/releases/latest/download/benchtrail.zip
unzip -o /tmp/benchtrail.zip -d dev/bench
git add dev/bench && git commit -m "Add the benchtrail dashboard" && git push
```

The archive holds `index.html`, `benchtrail.css`, `benchtrail.js`, and the `benchtrail/` directory
of modules it loads.
To upgrade later, replace all of them, since a release may change the page's markup and its pinned
ECharts build.
Your settings live in `benchtrail.json`, which the archive does not hold, so an upgrade leaves them
as they are.
Release 0.1.0 kept them in a block inside `index.html`: when upgrading from it, copy that block's
JSON into `benchtrail.json` before replacing the page.

### Settings

`benchtrail.json` beside `index.html` configures the page.
Every key is optional, and without the file the defaults apply:

```json
{
  "title": "My project benchmarks",
  "threshold": 0.05,
  "names": "^(?<document>[^.]+)\\.(?<strategy>\\S+) (?<metric>.+)$",
  "label": "{{document}} / {{strategy}}",
  "metrics": { "cpu": { "label": "CPU time", "direction": "lower" } },
  "suites": { "Throughput": { "colorBy": "parser" } }
}
```

- `title` replaces the heading, which defaults to the repository name from the history.
- `links` lists links the heading row shows, each `{ "label", "url" }`, such as one back to the
  documentation the dashboard sits in.
  A `url` is relative to the page, such as `../`, or an absolute http(s) address.
- `dataUrl` points at the history script, `data.js` by default.
  A `?data=` query parameter overrides it with a same-origin path to a `.js` file, made of letters,
  digits, `_`, `.`, `/` and `-`.
- `threshold` is the smallest relative change that can count as a regression or an improvement,
  `0.05` by default.
  A shift must also stand out from the benchmark's own noise; see [Detecting changes](#detecting-changes).

The remaining keys apply to every suite at the top level, or to one suite under `"suites"`:

- `names` is a regular expression whose named groups read dimensions out of an untyped benchmark
  name; a group called `metric` names the metric.
- `label` is a template for a benchmark's label.
- `lineLabel` is a template for a line's label inside its chart, whose title already names the
  dimensions that split the charts, such as `{{profile}} ({{cpu}})`.
  An environment name the line's metric splits by reads as `unknown` where it was not recorded; a
  template that names anything else the line lacks gives way to its color and dash values.
- `metrics` maps a metric id to `{ "label", "direction": "lower" | "higher", "unit", "order",
  "splitEnvironment", "ignoreEnvironment", "stable" }`.
  `unit` is the unit the metric is shown in, such as `MB` for one recorded in `B`; without it, each
  chart and value reads in the step of the recorded unit that fits its size.
  Charts follow `order`, lower first, then the order the metrics first appear in.
  `"stable": false` marks a metric too noisy to judge changes by; see
  [Stable metrics](#stable-metrics).
  A metric's own `splitEnvironment` or `ignoreEnvironment` list replaces the suite's for that
  metric alone, such as an instruction count that does not depend on the CPU the times split by:
  `{ "instructions": { "order": 0, "splitEnvironment": [], "ignoreEnvironment": ["cpu"] } }`.
  An environment name the suite splits by does not apply to such a metric's lines: they are
  neither filtered nor colored by it, and their labels leave it out.
- `dimensions` maps a dimension name to `{ "label", "order" }`; dimensions with a lower `order`
  come first.
- `colorBy` and `dashBy` name the dimension that colors or dashes the lines by default.
- `ignoreEnvironment` lists environment names whose changes still allow comparing runs.
- `splitEnvironment` lists environment names that split each benchmark into one series per value,
  such as the CPU model of a pool of hosted runners whose hardware changes from run to run.
  Each value then has its own history and change detection, and the name works as a dimension in
  filters, `colorBy`, `dashBy`, `label`, and links.
  A name applies only to metrics that record it in at least one loaded run (as environment or a
  dimension); metrics that never record it leave it out of filters, colors and labels.
  Within a metric that records it, runs recorded before the name was show as `unknown`, in a
  series of their own.
- `range` is how many of the newest runs the charts show until the reader picks another range:
  `30`, `50` (the default), `100`, or `"all"`.
  The range buttons widen it, and a link keeps the reader's choice as `?runs=`.
  A link to an older run or window opens with a range that holds it.
- `smoothing` is the default smoothing window in runs: `0` (off, the default), `5`, `11` or `21`.
  Charts then draw the rolling median as a line over the raw values.

A value that breaks these rules, or a key that is not a setting, is left out and listed among
each affected suite's problems, so the page still draws with the rest.

### Links

Every view is a link: the suite, section, filters, zoom window, and selected run live in the query
string, so the address bar can be shared as it is.
Only the theme stays out of it, as a choice remembered in the reader's browser.

"All runs" opens a page that lists every run, whatever the range, with a search, a sort by any line's change, and a way
back to each run in the charts.
A chart's title opens that chart on a page of its own, as `?chart=<metric>:<dimensions>`.
Both open in place: Back returns to the earlier view, and the Overview link keeps the filters,
window, and run chosen on the page.

### Keeping the history small

github-action-benchmark keeps every run unless its `max-items-in-chart` input caps the runs of a
suite: with `max-items-in-chart: 500`, each run it records drops the oldest runs of that suite
from `data.js` beyond the newest 500.
benchtrail only reads the history, so the cap is set where the history is recorded.

A suite the benchmarks no longer record stays in the history, and on the page, until it is
removed.
`scripts/suites.mjs` folds it into another suite or drops it, on a checkout of the storage branch:

```sh
git switch gh-pages
node /path/to/benchtrail/scripts/suites.mjs dev/bench/data.js --merge "old suite=new suite"
node /path/to/benchtrail/scripts/suites.mjs dev/bench/data.js --drop "abandoned suite"
git commit -am "Fold the old suite into the new one" && git push
```

A merge appends each run's entries of the first suite to the run of the second that recorded the
same commit, adds the remaining runs in date order, and removes the first suite.
Re-runs of a commit stay separate runs.
A merge that would move entries under a run of another tool fails, since a run's tool can decide
which way its benchmarks are better.
Run it while no benchmark is recording, since each recording rewrites the file.

A metric that should compare across an environment key can remove it from old entries:

```sh
node /path/to/benchtrail/scripts/suites.mjs dev/bench/data.js --remove-environment peak-rss=cpu
```

This removes only the named environment key from matching version-1 typed entries across all
suites, retaining values and other metadata.
It tolerates missing keys and metrics and is idempotent, so it can be reapplied to the latest
storage-branch head before publishing; update the producer too so new entries keep that policy.

## Typed benchmarks

Without configuration, a benchmark's name is its only dimension.
A producer can describe each entry precisely instead, through the `extra` string that
github-action-benchmark's custom tools store with every value.
benchtrail reads `extra` as JSON with a `benchtrail` key, version 1:

```json
{
  "name": "petstore/generated cpu",
  "unit": "s",
  "value": 0.518,
  "extra": "{\"benchtrail\":{\"version\":1,\"dimensions\":{\"document\":\"petstore\",\"strategy\":\"generated\"},\"metric\":{\"id\":\"cpu\",\"label\":\"CPU time\",\"direction\":\"lower\"},\"environment\":{\"rustc\":\"1.97.0\"}},\"text\":\"rustc 1.97.0\"}"
}
```

Inside `benchtrail`:

| Key                | Required | Meaning                                                                                                                                                                                                                      |
| ------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`          | yes      | Always `1`. Other versions are reported, not guessed at.                                                                                                                                                                     |
| `metric.id`        | yes      | A non-empty string naming what was measured. The entry's `unit` stays the unit.                                                                                                                                              |
| `metric.label`     | no       | The metric's display name.                                                                                                                                                                                                   |
| `metric.direction` | no       | `"lower"`, `"higher"` or `"unknown"`. Without it, the `metrics` setting or the github-action-benchmark tool decides.                                                                                                         |
| `dimensions`       | no       | Names mapped to strings, finite numbers or booleans. With the metric, they identify the benchmark; `4` and `"4"` differ.                                                                                                     |
| `environment`      | no       | Names mapped to the same scalar types, such as a compiler version. A change starts a new segment, so no verdict compares across it, unless the `splitEnvironment` setting makes the name a series of its own. |
| `benchmarkId`      | no       | A non-empty string that keeps one benchmark's history together while its dimensions change.                                          |

A run records each benchmark once per metric: one value per set of dimensions, or per
`benchmarkId` when one is given.
Variants measured side by side in one run, such as the same benchmark on two operating systems,
belong in `dimensions`, not in `environment`; entries that differ only in their environment are
reported as duplicates and only the first is kept.
Hardware a run happens to get, such as a hosted runner's CPU, belongs in `environment`, with the
`splitEnvironment` setting naming it, so the runs recorded before it read as unknown rather than
as a different benchmark.

An optional `text` string next to `benchtrail` appears as a note on the selected run.
Unknown keys are ignored, so later additions stay readable.
A payload that fails these rules is shown on its own under its name and listed among the page's
problems, so it never merges into a valid history.

## Detecting changes

benchtrail compares each value with the median of up to 20 earlier values of the same benchmark,
counted from the start of its segment or from the last detected change, and needs at least 8 of
them.
A run is marked as a regression or an improvement when the median of it and the next two values
moves beyond both `threshold` and four times the noise expected for that comparison, estimated from
the earlier values' median absolute deviation.
The run itself must also move that far in the same direction, so a step is marked once, at the run
that started it, and a lone outlier that returns to normal is never marked.
Each of those runs must also lie beyond all but one of the earlier values, so noise that alternates
between a few levels does not read as a change.
A change at one of the last two runs is shown as unconfirmed until later runs confirm it.

A new level that lasts only 3 to 7 runs, such as a regression that is soon reverted, has too few
values to compare the next change with.
The change that ends it is judged the other way round, once 8 values have been recorded from it on:
the brief level must stand out from those.
The end of a level that lasts one or two runs is not judged.

### Stable metrics

A metric is stable when it repeats from run to run as long as the code does not change.
Only stable metrics count towards a run's verdict: the trail of changes at the top of the page,
the Changes list, the regressions and improvements the run bar counts, and the Movers table.
Every metric is stable unless its settings say `"stable": false`.

Whether a metric is stable depends on how it is measured:

- Counts from a simulator, such as the instructions Cachegrind or Callgrind count, repeat almost
  exactly, so a shift of a few percent is a real change.
- Wall time on GitHub's hosted runners depends on the machine a job lands on: its CPU model, its
  load, and its neighbors.
  Two runs of the same commit can differ by more than a real regression would, so its shifts are
  mostly noise.
  `splitEnvironment` on the runner's CPU model removes part of that noise, but not the rest.

A dashboard that records both marks the wall time as unstable:

```json
{
  "metrics": {
    "instructions": { "order": 0 },
    "wall": { "order": 1, "stable": false }
  }
}
```

An unstable metric keeps its charts, with its values and the shifts detected in them, so a large
move still reads there; it only no longer counts towards the verdicts.
When no metric in view is stable, the page shows the charts alone, without the switch to the Movers
table, and the Changes line says that no stable metric is in view.
Like every metric setting, `stable` can differ for one suite under `"suites"`.

## Development

[mise](https://mise.jdx.dev) installs the tools pinned in `mise.toml` and `mise.lock`; run
`mise install` once.
The site itself has no dependencies: Node, pnpm and the packages in `package.json` exist only for the
checks and scripts below.

| Command                  | What it does                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| `task serve`             | Serves the repository at http://127.0.0.1:8765; open `/site/?data=../sample/data.js`.           |
| `task samples`           | Regenerates `sample/data.js` and `sample/edge-cases.js`. `task samples -- 500` writes 500 runs. |
| `task lint`              | Lints and checks formatting with Biome. `task fix` applies the safe fixes and formats.          |
| `task format`            | Formats with Biome.                                                                             |
| `task check`             | Type-checks the JavaScript with TypeScript, using JSDoc where present.                          |
| `task test`              | Runs the Node tests: sample generators, preview server, ECharts version and integrity pin.      |
| `task spellcheck`        | Runs typos.                                                                                     |
| `task lint:actions`      | Runs actionlint on the workflows.                                                               |
| `task screenshot`        | Captures `docs/hero.png` and `docs/hero-dark.png`. Run `task screenshot:setup` once first.      |
| `task screenshot:docker` | The same capture inside the Playwright container, for fonts that do not depend on the machine.  |
| `task outdated`          | Lists dependency updates, respecting the 14-day cooldown in `cooldown.toml`.                    |

`sample/edge-cases.js` collects the irregular data real histories contain; open it with
`?data=../sample/edge-cases.js`.

`site/benchtrail.js` loads the history and draws the page the link opens.
The modules it loads keep the browser at the edge:

- `benchtrail/core/` reads the settings and the history, detects changes, reads and writes links,
  and builds the view and chart options; it touches no browser API, so the Node tests cover it
  directly.
- `benchtrail/regions/` draws each part of a page, such as the header, the charts, or the run list.
- `benchtrail/chart-runtime.js` owns the ECharts instances and syncs zoom and hover between them.

`action.yml` and `action/` are the GitHub Action.
It installs `site/` as the tag holds it and checks the settings with the page's own reader, so it
needs no packages and no build.

### Releasing

`bumpversion minor` (or `patch`, `major`) commits the version, with the action version the README
shows, and creates a `v*` tag.
Pushing the tag runs the tests and the lint, and publishes a GitHub release with `benchtrail.zip`,
which packs `site/` as committed at the tag.
The tag is also the action's version, as `romnn/benchtrail@v<version>`.
