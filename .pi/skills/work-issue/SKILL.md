---
name: work-issue
description: "Work one osdlc/parley issue from start to merge: a worktree from main, a failing test, the change, the local gate, a pull request, a review by a second agent, an answer to every finding, and a merge when the checks pass. Use when asked to work on, fix or build an issue in this repository."
---


# `/skill:work-issue`

Usage: `/skill:work-issue` `<issue number or URL>`

The rules are in `AGENTS.md` and `CONTRIBUTING.md` at the repository root. This skill gives the
order.

## Steps

1. **Read the issue.** If it is not clear what done looks like, ask on the issue first. A choice
   between designs goes to the reviewer as a parley page (`/parley:discuss`).
2. **Make a worktree** from the latest main: `git fetch origin`, then
   `git worktree add -b <branch> .worktrees/<branch> origin/main`. Never work in the main checkout.
3. **Write the test first.** It fails before the change and passes after. A change to the review
   page gets a browser spec.
4. **Make the change.** One change per pull request. Add a changeset if it changes what ships.
5. **Run the gate:** `moon run :check`. A package change also runs `pnpm run gate` in
   `packages/ts/parley` for the size table. For a change that could behave differently on macOS,
   start the `packages-macos` workflow on the branch.
6. **Open the pull request** with the template's sections, a conventional commit title and
   `Closes #<issue>`.
7. **Get a review** from an agent or person who did not write the change: `/craft:pr-review <pr>`
   (the craft plugin, from osdlc/marketplace), or `/parley:pr-review <pr>` to go through it with a
   person. Link the review from the pull request.
8. **Answer every finding.** Fix it, or reply on its thread with the reason not to. Push fixes as
   new commits and have those commits reviewed.
9. **Merge** when no finding is open and every check that ran is green. Squash. If
   `packages/ts/parley/tests/page-identity.test.ts` fails, its header says how to record the
   pages again; say in the pull request why they changed. The Version Packages pull request is
   the maintainer's to merge.
10. **Clean up:** remove the worktree and the branch.

## Result

A merged pull request that closes the issue and has:

- the change, and a test that fails without it;
- a changeset, if it changes what ships;
- `## Checks`, `## Size` and `## Changeset` filled in;
- the review, with every finding fixed or answered.

Anything found and not fixed becomes a new issue, linked from the pull request.
