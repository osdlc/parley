# Parley contributor rules

The rules for the whole repository are in its root `AGENTS.md` and `CONTRIBUTING.md`. This file
holds what is specific to the package.

## Size and rendering

Code size and render time are tracked for every change.

Principle: every parley change reports two measures before delivery, deploy size change and
rendering impact.

- Every parley PR body has a `## Size` section. Paste the table from `pnpm run gate`
  (`scripts/gate.ts`). It compares the working tree with a base branch: `parley.mjs` and the largest
  rendered example page in gzip bytes, render time in node, and page-ready time in Chromium. The
  base defaults to `origin/main`; `--base <ref>` or `PARLEY_GATE_BASE` sets another. `--json`
  prints the same numbers as one object; `--json-file <path>` writes them while printing the
  table, so the PR body and a record of the run come from one run. The PR's `## Size` section
  needs a full run: `--skip-browser` is a partial run for local use, and
  `--rounds`/`--browser-rounds` take at least 5.
- Render time runs over fixed benchmark documents (`scripts/render-bench.ts`): seven examples and a
  large synthetic document built from them. Both sides render only the examples the base can render;
  one the base rejects (a block type it does not know yet) is head-only. The table lists head-only
  examples apart, with the head's page size and node render time, and does not gate them. The large
  document is built from the common examples only. Render in node is `renderDoc` over all of them.
  Page ready is the time from navigation to the first frame after the load event and the first
  answers fetch, each page opened fresh from that side's own `parley serve`. Base and head runs
  alternate, and the table shows the median with its median absolute deviation.
- Soft gate: the gate exits 1 when the largest page grows more than 2% in gzip or either render
  time slows more than 5%, unless `--reason "<text>"` gives a written reason, which the table
  repeats. The gate compares the one-decimal percent the table shows. Bundle growth is reported,
  not gated: `pnpm run size` holds its hard limit.
- Noise: measure it with `pnpm run gate -- --base <ref> --head <ref>`, which runs a ref against
  itself. On an idle laptop the change stays within ±2.5% and the spread under 3%. A run on a busy
  machine can exceed 5%; rerun it before writing a reason.
- Every design proposal that adds code states an estimated size change, in the issue or the pull
  request that proposes it. The PR that builds the proposal states the measured change, next to
  the estimate.
- `pnpm run size` fails when the bundle or a page is over its limit. The limits are in
  `scripts/size-budget.ts`. `size` counts raw bytes; the gate counts gzip bytes, so the two numbers
  differ.

## Releases

Releases are made with Changesets; the root CONTRIBUTING.md has the rule. Never bump `version` in
`package.json` or edit `CHANGELOG.md` by hand: the Version Packages pull request does both. The
build id (`parley --version`, About in Settings) tells builds apart between releases.

## Package shape

The package exports its built `dist/`, not its `src/`: `pnpm run build` bundles every dependency
in, so the published package has none. What ships is the `files` list in `package.json`: `dist/`,
the JSON examples, `docs/guide/`, the README and its one screenshot, `SECURITY.md` and the licence
files. `tests/readme.test.ts` checks that every link in the README and `SECURITY.md` names a
shipped file.

## The skill

The hand-written skill notes are in `plugin/plugins/parley/skills/parley/` at the repository root,
with one folder per workflow skill beside it. Nothing generated is committed in this package:
`pnpm run bundle` builds the skill into `build/skill/`, which the tests, `size` and the plugin
packs read, and `pnpm run claude-skill` builds the Claude skill bundle
(`build/claude-skill/parley-skill.zip`) from it. The packs in `packs/` at the repository root are built
by a release; never edit them by hand. See
[docs/planning/development.md](docs/planning/development.md#the-skill-bundle).
