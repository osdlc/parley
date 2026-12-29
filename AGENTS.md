# Working in osdlc/parley

Start at [README.md](README.md) and [CONTRIBUTING.md](CONTRIBUTING.md). The package's own rules
are in `packages/ts/parley/CONTRIBUTING.md`. These rules hold for every change, by an agent or a
person.

## Repository

- Do all work in a git worktree on a branch. The main checkout stays on `main` and stays clean.
- The gate is `moon run :check`, from the repository root after `pnpm install`. CONTRIBUTING.md
  says what it runs. Run it before you push, and say in the pull request's `## Checks` section
  what you ran.
- Shell-outs in the package's TypeScript under `packages/ts/parley` go through
  `@osdlc/command-seam` (`spawnRunner`, `runChecked`, `spawnRunnerAsync`), never a raw
  `child_process` spawn. Git operations there prefer the typed client in `@osdlc/typed-git`. The
  root scripts in `scripts/`, which follow osdlc/osdlc's, may use `node:child_process`.
- Hyperlink every pull request mention: `[#12](https://github.com/osdlc/parley/pull/12)`, not a
  bare `#12`.
- Commit messages are conventional commits: `feat(parley): …`, `fix(parley): …`,
  `docs(parley): …`.
- To look at a page you built (the review page, the site), screenshot it with Playwright:
  `npx playwright screenshot --full-page --viewport-size=1280,900 <url> <file.png>`, run from
  `packages/ts/parley` (which has Playwright and its browsers). Do not use a browser extension.
- This repository's own skills, such as `/work-issue` for working an issue, are notes in `sdlc/`.
  `moon run :sdlc-publish` writes them to `.claude/skills/`, `.agents/skills/`, `.cursor/skills/`
  and `.pi/skills/`, which are committed. Never edit those copies by hand.

## What ships

- Every pull request that changes what ships adds a changeset, and no one bumps a version or edits
  a changelog by hand. The rule is in CONTRIBUTING.md under "Pull requests".
- Every change to the package reports its size and render time under `## Size` in the pull request
  body. The package's CLAUDE.md has the rule and the gate's flags.
- The package exports its built `dist/`, not its `src/`: `pnpm run build` bundles every dependency
  in, so the published package has none.
- The `parley` skill's hand-written notes are in `plugin/plugins/parley/skills/parley/`, with one
  folder per workflow skill beside it. They use bare frontmatter keys and no `kind` or `plugin`:
  the folder sets both. The plugin packs in `packs/` and `THIRD-PARTY-NOTICES` are built from the
  notes and the package by a release, with Skillwright. Never edit them by hand.
- The site lives in `site/`. Its workflow publishes it on every merge to `main`.

## Commits

Commit with your own GitHub no-reply email (`<id>+<login>@users.noreply.github.com`), not a
personal address and never another person's.
