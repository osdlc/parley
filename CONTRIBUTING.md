# Contributing

Thanks for your interest in parley. Issues and pull requests are welcome.

## Issues

Report bugs and ask for features in the
[issue tracker](https://github.com/osdlc/parley/issues); the templates ask for what a report
needs. For a bug, include the parley version, your runtime and its version, your operating system,
the document that misbehaves and the command you ran. Report a security problem privately, as
[SECURITY.md](SECURITY.md) says. Open an issue first for anything larger than a small fix, so the
direction is agreed before you spend time on it.

## The repository

| Path                     | What                                                                         |
| ------------------------ | ---------------------------------------------------------------------------- |
| `packages/ts/parley/`    | The npm package `@osdlc/parley`: the CLI, the local server and the page     |
| `plugin/plugins/parley/` | The hand-written skill notes. The plugin packs in `packs/` are built from them |
| `sdlc/`                  | This repository's own skills, such as `/work-issue`                          |
| `site/`                  | The site                                                                     |

The package has its own
[CONTRIBUTING.md](https://github.com/osdlc/parley/blob/main/packages/ts/parley/CONTRIBUTING.md)
with its commands, its code style and how to run its unit and browser tests. Read it before you
change the package. This file covers what holds for the whole repository.

## Setting up

Install [pnpm](https://pnpm.io) and [moon](https://moonrepo.dev), then:

```sh
pnpm install
moon run :check
```

`moon run :check` is the gate: typecheck, lint, format, the unit and browser tests, the size budget,
the smoke test of the built package, the link check, and the check that the project skills match
their notes in `sdlc/`. CI runs the same gate on every pull request, on Linux, so run it before you
push. macOS runs once a day on `main` and before each release is published; for a change that
could behave differently there, start the `packages-macos` workflow on your branch by hand.

The site has its own lockfile and is not a workspace package: install it with
`pnpm install --ignore-workspace` in `site/`.

## Pull requests

- Work on a branch, and keep a pull request to one change. The `/work-issue` skill gives the steps
  from an issue to a merged pull request.
- Add a test for each behaviour change or bug fix.
- Every pull request that changes what ships (the package, the skill notes or the plugin packs)
  adds a changeset: run `pnpm changeset` at the repository root, pick `patch` or `minor`, and write
  the line that becomes the changelog entry. A change to tests, docs or tooling alone needs none.
  Do not bump a version or edit a changelog by hand: the Version Packages pull request does both.
- A change to the package records its size and render time: paste the table from `pnpm run gate`,
  run in `packages/ts/parley/`, under `## Size` in the pull request body. The gate compares the
  branch with `main`; a growth above its limits needs a written reason.
- Commit messages are conventional commits, such as `fix(parley): keep the token out of logs`.
- The pull request template lists the sections a pull request body has.

The rules that coding agents follow here are in [AGENTS.md](AGENTS.md). They hold for people too.

## Licence of contributions

By contributing you agree that your work is licensed under MIT OR Apache-2.0, the same as this
project.
