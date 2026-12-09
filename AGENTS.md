# Agent notes

## Changelog

A pull request with a change users notice, such as a feature, a visible fix or a new behavior, adds
one bullet under `## Unreleased` in `CHANGELOG.md`.
Lead a breaking change with `**Breaking:**`.
CI, tooling, tests, refactors and dependency bumps get no entry.

## Versions

A patch release keeps every user working without a change on their side.
A change that can break a caller's workflow or settings, or a new default users have to adapt to,
makes the release a minor one.
Users rely on:

- the action's inputs in `action.yml`;
- the reusable workflow's inputs and outputs in `.github/workflows/pages.yaml`;
- the page's settings in `benchtrail.json`, and its links;
- the options of `scripts/suites.mjs`.
