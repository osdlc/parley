# Contributing

Thanks for your interest in `@osdlc/parley`. Issues and pull requests are welcome.

## Issues

Report bugs and ask for features in the [issue tracker](https://github.com/osdlc/parley/issues).
For a bug, include the parley version, your runtime and its version, your operating system, the
document that misbehaves, and the command you ran. Report security problems privately. See
[SECURITY.md](SECURITY.md).

## Pull requests

Open pull requests on [osdlc/parley](https://github.com/osdlc/parley), the repository that holds
this package. The rules for the whole repository are in its root
[CONTRIBUTING.md](https://github.com/osdlc/parley/blob/main/CONTRIBUTING.md). Read this package's
[CLAUDE.md](CLAUDE.md) for the size rules first: every change to the package reports its size and
render time under `## Size` in the pull request body.

Every pull request that changes what ships adds a changeset, as the root CONTRIBUTING.md says. Do
not bump `version` or edit `CHANGELOG.md` by hand; the Version Packages pull request does both.

## Running the checks

From the repository root, once:

```sh
pnpm install
```

The whole gate, which CI runs on every pull request, is `moon run :check` from the root. In this
folder, the parts run alone:

```sh
pnpm run bundle
pnpm run build
pnpm run test
pnpm run test:browser
```

`pnpm run bundle` writes the skill to `build/skill/` and `pnpm run build` writes `dist/`. The unit
tests read `build/skill/`, and the browser tests also load `dist/page.js`, so build both first and
again after a change to `src/`. `pnpm run test` runs the unit tests; the ones that spawn the CLI
run a build of it that the run makes first from `src/` (`tests/cli-build.ts`). `pnpm run test:browser`
installs Chromium and runs the browser tests.

Other checks:

```sh
pnpm run typecheck
pnpm run lint
pnpm run format:check
pnpm run check:extra
```

`check:extra` checks that the generated docs are current, builds the skill bundle, runs the
black-box conformance suite and the size budget.
[docs/planning/development.md](docs/planning/development.md) says what each script and folder is
for.

## Code style

- TypeScript, ES modules, and explicit `.ts` import paths.
- Prettier formats the code and oxlint checks it. Run `pnpm run format` and `pnpm run lint` before
  you commit.
- Shell-outs go through `@osdlc/command-seam`, never a raw `child_process` spawn; git operations
  prefer `@osdlc/typed-git`.
- Add a test for each behaviour change or bug fix.

## Licence of contributions

By contributing you agree that your work is licensed under MIT OR Apache-2.0, the same as this
package.
