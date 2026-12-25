# Row 4: the authoring eval

The bar: a fresh agent with only the shipped skill folder writes three briefed documents. Each
passes `check` by the second run. `check` never crashes, and a document that passes `check` always
renders. One of the three is one long prose block, and it must work as well as a block-heavy one.

This folder holds the three briefs and the checker. An agent run is not part of
`npm run acceptance`; a person or an orchestrating agent runs it and records the result.

| Brief                         | Document id             | What it tests                                |
| ----------------------------- | ----------------------- | -------------------------------------------- |
| `briefs/block-heavy.md`       | `orders-status-column`  | Schema, steps, a grid and two questions      |
| `briefs/narrative.md`         | `why-we-stream-exports` | One long `prose` block and nothing else      |
| `briefs/mixed.md`             | `search-cache-pr`       | Prose with numbers, a diff, a trade-off, one question |

## Run it

Each shell call starts fresh, so no shell variable survives from one call to the next. Make the work
folder once, print its path, and write that absolute path (called `<work>` below) into every later
command and prompt. `<repo>` is the absolute path of the repository root.

1. Build the skill folder (`moon run parley:bundle`), make an empty work folder outside any checkout
   and copy the built skill folder into it:

   ```bash
   work=$(mktemp -d) && cp -R <repo>/packages/parley/build/skill/parley "$work/skill" && mkdir "$work/out" && echo "$work"
   ```

   Keep the printed path as `<work>`.

2. For each brief, start a fresh sub-agent (the Agent tool with the general-purpose type, no fork,
   so it inherits none of this session's context). One agent per brief, three in all. Do not reuse
   an agent, and do not give an agent more than one brief. The Agent tool cannot limit an agent to
   one folder, so the prompt must: tell the agent to run every command with `<work>` as its working
   directory, and tell it not to read any path outside `<work>`, this repository included. Send the
   prompt below verbatim, with `<work>` replaced by the absolute path, `<brief>` by `block-heavy`,
   `narrative` or `mixed`, `<id>` by that brief's document id from the table above, and the
   brief's text pasted at the end:

   ```text
   Your working directory is <work>. Run every command from there, and do not read any file
   outside it.
   Read skill/parley.md and follow it. It is the only help you have.
   Write the document the brief below asks for. Its id is the file name without .json, and
   `check` needs the two to match, so every attempt keeps the same file name <id>.json
   and the attempts live in folders.
   1. Save your first attempt as out/<brief>/attempt-1/<id>.json.
   2. Run `node skill/parley.mjs check out/<brief>/attempt-1/<id>.json`.
   3. If check fails, fix the document and save the fixed version as
      out/<brief>/attempt-2/<id>.json. Never overwrite attempt-1. Run check on attempt-2 once.
      Do not run check a third time.
   4. Copy your last attempt to out/<brief>/<id>.json. Then stop.

   <the brief's text>
   ```

3. Wait for all three agents to finish. Then check the results with this command, which runs from
   `packages/parley` (the path is in the command, so no earlier `cd` is assumed):

   ```bash
   cd <repo>/packages/parley && npx tsx --conditions=bun tests/acceptance/authoring-eval/check-docs.ts <work>/out
   ```

   It prints one line per brief and exits 1 when any fails; the output of a failed `check` goes to
   the console. Add `--record` to write row 4 of the results page,
   `tests/acceptance/alpha-bar-results.json`, and commit that change.

4. Remove `<work>` when done: `rm -rf <work>`.

## What the checker checks

The checker reads files. It cannot see the agent's commands, so the attempt files are what show
whether a second run was needed. For each brief folder:

- `<id>.json`, named after the id the brief asks for, and `attempt-1/<id>.json` exist. Nothing
  else is there; a third attempt or a stray file fails. `check` wants a document's id to equal
  its file name, which is why the attempts are folders and not `attempt-1.json`.
- When `attempt-2/<id>.json` exists, `attempt-1/<id>.json` failed `parley check` and the second
  passes. When it does not, the first passes. `<id>.json` has the same bytes as the last attempt.
- `parley check` exits 0 on `<id>.json`. On every file, the first attempt included, it exits 0
  or 1 and prints no stack trace.
- `parley render` writes a page for the document.
- The narrative document is one `prose` block, with no questions and at least 2,500 characters.
  The block-heavy document uses at least three block types and asks at least one question. The
  mixed document uses at least two block types and asks at least one question.

A run of `check` that the agent did not save as an attempt is invisible to the checker.

A brief that fails needs a look at the skill text: the agent had nothing else to go on.
