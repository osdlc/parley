# Working on parley

How to build, check and change this package. Contributor rules, including how to report a size
change, are in [CLAUDE.md](../../CLAUDE.md).

## The npm package

`pnpm run build` writes `dist/`: the bin `parley.js`, the library `index.js` and the sidecar
`server.js`, bundled with every dependency inlined; the page library `page.js`, built apart for the
browser; and the declarations of the three libraries. `page.js` resolves each node import the
renderer reaches to a stand-in in `src/browser/` (`browserNode` in `scripts/bundle.ts`): `path` and
`crypto` give node's results, and the rest throw if called. The build fails if any import is left in
`page.js`, and `pnpm run smoke` checks that it renders the same page as `index.js`. The package has no runtime dependencies, so
`@osdlc/command-seam`, `@osdlc/cli-tool` and `@osdlc/etag-write` are dev dependencies. `npm
pack` runs the build (the `prepack` script) and packs `dist/`, `examples/`, the shipped docs, the
README and its screenshot. `pnpm run smoke` runs the built library and the built bin under node.
esbuild bundles and minifies both `dist/` and the skill bundle (`scripts/bundle.ts`) with
`keepNames`, so function and class names stay in stack traces and error messages. Comments go,
except legal ones (`@license`, `/*!`). There is no source map, and the
minified code is a few long lines, so line and column numbers in a stack trace do not point at
readable code; read the names, then find the code in the source.

The page's inline script and stylesheet ship minified (whitespace, syntax and local names; about
6 KB gzip per page). `src/lib/page/minify.ts` runs esbuild's transform on them. The build runs it
once and bakes the text into both builds through the `__PARLEY_CLIENT__` and `__PARLEY_CSS__`
defines (`scripts/bundle.ts`), so the shipped code holds no esbuild call. Code run from source
(tests, `tsx`) minifies at load, about 40 ms once per process. To read the page script while
debugging, run from source with `PARLEY_UNMINIFIED=1`: the script and stylesheet keep their
formatting, names and comments. A build ignores nothing here: `pnpm run bundle` and `pnpm run build`
exit 1 when the variable is set, so `parley.mjs` and `dist/` are always minified. To debug the
code itself, run from source (`tsx src/cli.ts` or the tests).

## The skill bundle

The parley plugin ships `/[[parley]]` with a single-file bundle of this package beside the skill,
`parley.mjs`, plus a copy of `examples/`. Every dependency is inlined (`@osdlc/cli-tool`,
`@osdlc/command-seam`, commander), so it runs under bun, node 22+ and deno with nothing installed
and no build step: `node parley.mjs check <doc.json>`. The page's HTML, CSS and script are strings
in the source, so serve needs no other file. The skill folder also gets the glossary
(`docs/guide/glossary.md`, definitions only), `docs/guide/answers.md` and `THIRD-PARTY-NOTICES`,
the license texts of the packages the bundle inlines, written from esbuild's metafile
(`scripts/third-party.ts`). It does not get the field reference: `parley schema` prints it, as JSON
Schema or, with `--md`, as markdown. The skill's own prose, `parley.md`, `loop.md` and
`writing.md`, is written by hand in `plugin/plugins/parley/skills/parley/` at the repository root,
under the folder of the plugin note `plugin/plugins/parley/parley.md`. The source notes have bare
frontmatter keys and no `kind` or `plugin`: the folder sets both.

Nothing generated is committed. `moon run parley:bundle` (`pnpm run bundle` in this folder) builds
the skill folder into `build/skill/parley/` in this package, for the tests, `size`, the gate and
the plugin packs. `moon run parley:bundle-check` fails when the field reference is stale or a note
is malformed.

The parley plugin reaches users from osdlc/marketplace, which copies the packs from `packs/` at the
root of this repository. The Version Packages pull request builds them with Skillwright from
`plugin/` and `build/skill/parley/` (`scripts/build-packs.ts` at the repository root) and checks
that every pack's manifest names the new version and holds the built `parley.mjs`. The packs are
never edited by hand.

The skill also ships on its own as a Claude skill bundle, in the Agent Skills format
(<https://agentskills.io/specification>), for an upload to claude.ai or an unzip into Claude Code's
skills folder. `pnpm run claude-skill` (`scripts/claude-skill.ts`) reads `build/skill/parley/` and
writes `build/claude-skill/parley/` and `build/claude-skill/parley-skill.zip`. The folder is the
skill folder with `parley.md` rendered as `SKILL.md`: the format's frontmatter and nothing else
(`name`, `description` on one line, `license`, `compatibility`, `metadata` with the version and the
homepage, and `allowed-tools` as a space-separated string; an upload refuses any other key), and
the skill call `/[[parley]]` rendered as `/parley` in every markdown file, since the bundle has no
vault to render it. The zip has `parley/` as its one top-level entry, so
`unzip -d ~/.claude/skills/` lands it at `~/.claude/skills/parley/SKILL.md`. The build checks the
frontmatter against the format's rules, that the zip holds exactly the folder with `parley.mjs`
still executable, and that `parley.mjs` runs `help`, `--version` and `check` from
the unpacked folder; `tests/claude-skill.test.ts` covers the same. The zip is meant to be a GitHub
release asset, one per version, named `parley-skill.zip` so the `releases/latest/download` link
stays the same.

For development, `npx tsx scripts/bundle-entry.ts <command> …` runs the CLI over the TypeScript
source.

## Tests and scripts

Everything runs on node 22 or later. `pnpm install` at the repository root installs the
dependencies; `moon run :check` runs every check from a fresh clone.

- `pnpm test` runs the unit tests (vitest, no browser).
- `pnpm run test:unit` runs the same unit tests (`tests/*.test.ts`) under vitest.
- `pnpm run test:browser` installs Chromium and runs the browser tests (`tests/*.spec.ts`) under
  Playwright; its config is `tests/playwright.config.ts`. `pnpm run test:e2e` runs them without the
  install. `PARLEY_SHOTS=<folder>` turns on the screenshot tests, which are skipped otherwise.
- `pnpm run check:extra` runs the checks the unit run leaves out: `bundle:check`, then `bundle`
  (which rewrites `build/skill/` and the reference under `docs/guide/`), `conformance` and `size`.
  `moon run :check` runs these checks and the browser tests.
- `pnpm run coverage` prints a V8 coverage summary of the unit tests. It has no threshold.
- The scripts in `scripts/`, `fuzz/` and `tests/acceptance/` run with tsx.

## Layout

| Path | What |
|---|---|
| `src/cli.ts` | The `parley` CLI: prints the command groups and dispatches to the commands |
| `src/commands/{check,serve,render,answers,blocks,block,schema,help}.ts` | One command each, flags declared to `defineCli`. `help.ts` holds the short help topics and reads `answers.md` and `glossary.md` from beside the bundle |
| `src/lib/doc.ts` | Envelope, `Question`, `Answers`, `Section`/`BlockOut`, HTML helpers |
| `src/lib/shell.ts` | `renderPage`: the page skeleton and its two digests |
| `src/lib/page/` | The page's styles, inline script and feature markup, one module per feature (save and sync, questions, sending, comments, annotations, file viewer, navigation, finish, status, Storybook frames). `styles.ts` and `client.ts` join the parts in order |
| `src/lib/compose.ts` | Blocks → page; document-level checks, and the render `check` runs |
| `src/lib/guard.ts` | Field shapes: types, required fields, unknown keys with a "did you mean" |
| `src/lib/answers.ts` | The answers file as the agent reads it: sent items, the digest, replies |
| `src/lib/answers-shape.ts` | The shape check for an answers body the server receives on `PUT` |
| `src/lib/answers-file.ts` | The answers file on disk: its version (ETag), the write under the lock by temp file and rename, and the record in the state directory where a running server records itself |
| `src/lib/file-lock.ts` | The `<file>.lock` lock that serialises writers of the answers file and the document, and the sweep of temp files a crashed writer left |
| `src/lib/regions.ts` | Regions the agent marks on a figure or a story shot: the shape, `check` rules, the server-drawn boxes and the details rows; `fragmentBox` reads a reviewer's box |
| `src/lib/page/rects.ts` | Boxes a reviewer draws on any image in the reading: drawing by drag, keyboard or touch, the saved boxes and their link to the threads |
| `src/lib/crop.ts` | The page's PNG snapshot of a region comment: the size and PNG checks and the path, used by `PUT /crop/<id>/<comment>` and the answers shape check |
| `src/lib/agent-change.ts` | The agent's writes (a reply, a new round, a read mark): applied by the server on `POST /a/<id>`, or under the lock when no server runs |
| `src/lib/lifecycle.ts` | Questions across revisions: the question hash, what a save keeps as history, a reviewer's reopen question, changed, out-of-date and new-since-read states |
| `src/lib/media.ts` | Storybook stories and screenshots on questions, options and `story` blocks: URLs, frames, checks |
| `src/lib/markdown.ts` | Blocks → markdown (headings, lists, tables, mermaid fences); the YAML header, envelope and questions |
| `src/lib/files.ts` | The project's files: root detection, the git-listed set the server may serve (nothing outside a git checkout), symlink and size guards, `[[wikilink]]` resolution. The project-side module: file system and git access |
| `src/lib/file-view.ts` | The read-only file page at `/f/` (markdown rendered, anything else numbered), its styles and the wikilink script; pure string building |
| `src/lib/highlight.ts` | Syntax colouring for the code view: a small tokenizer per language family, one HTML string per line |
| `src/lib/diagram.ts` | Sequence diagram and flowchart as inline SVG, plus helpers for their mermaid source |
| `src/lib/unified-diff.ts` | Parses unified diff text into files, hunks and numbered lines, for the `diff` block |
| `src/blocks/types.ts` | The block types |
| `src/lib/catalogue.ts` | The block catalogue: each type's category, tags and summary, the closed tag list, and search. `parley blocks` and `parley block` read it, with the examples in `reference-md.ts` |
| `src/lib/envelope.ts` | The `--json` envelope and the `next:` hints every agent-facing command shares |
| `src/lib/reference.ts` | The field reference, read against the shapes: field lists and the JSON Schema `parley schema` prints. The words are in `reference-notes.ts` |
| `src/lib/reference-md.ts` | The field reference as markdown, one section per part and block type, each with an example. `parley schema --md` prints it |
| `src/blocks/<type>.ts` | One field shape, renderer, checker and markdown writer per type; `src/blocks/index.ts` is the registry |
| `examples/` | Reference documents: SQL, code, process, routing and UI-review pages |
| `samples/` | Documents for testing the page by hand: one per block type and one long one. They ship nowhere |
| `scripts/bundle.ts` | Writes the field reference, builds the skill's `parley.mjs` and copies `examples/` and the docs; `--out <dir>` builds the skill folder there and leaves `build/skill/` and the reference alone; `--check` compares; `--dist` builds the npm package's `dist/` |
| `scripts/reference.ts` | Writes `docs/guide/blocks.md`, every section of `src/lib/reference-md.ts`, and `docs/guide/schema.json` |
| `scripts/gallery.ts`, `scripts/gallery-cases.ts` | The block gallery dev page (`pnpm run gallery`) and the cases it derives from the catalogue and `examples/`. Outside the bundle; see [The block gallery](#the-block-gallery) |

## Size budget

`pnpm run size` prints the size of the built `parley.mjs` (`build/skill/parley/`) and of the
largest rendered page among the `examples/**/*.json` documents (it names which), with the headroom
to each limit, and exits 1 when either is over. The limits are 832 KB for `parley.mjs` and 400 KB
for the page, set at the top of `scripts/size-budget.ts`. The moon task `parley:size` builds the
bundle first. Code a page loads from a CDN at run time (pdf.js) is not counted.
`moon run parley:check` runs it.

## Fuzzing

`fuzz/` holds the fuzzers: [fast-check](https://fast-check.dev) properties over documents and
requests. fast-check is a dev dependency only; the bundle does not change.

A short run of each fuzzer (except `csp`, which needs a browser) is part of `pnpm run test:unit`
(`tests/fuzz.test.ts`). It uses a fixed seed and takes a few seconds, so it runs the same every
time. `PARLEY_FUZZ_SEED=<n>` changes the seed.

The long run is on demand: no moon task, no CI step.

```sh
pnpm run fuzz                             # all five, a random seed (printed first)
pnpm run fuzz -- check                    # one by name
pnpm run fuzz -- server --seed 42 --runs 300
```

`--seed` replays a run (the same seed and runs give the same cases). `--runs` sets how many cases a
fuzzer runs; each has a default. A failure prints the seed, the shrunk counterexample, what went
wrong and a reproduce line. The exit code is 1 when any fuzzer fails. Only `check` cuts off a hang
(it runs in a worker thread; a case over 5 seconds is a failure, and fast-check shrinks it). A
synchronous hang in `misspell`, `escape` or `server` stalls the run with no output for that fuzzer;
stop it with Ctrl-C and rerun that fuzzer with a smaller `--runs` to find the input.

The inputs are fast-check arbitraries, not hand-written generators. `fuzz/mutations.ts` holds the
document mutations (`opsArb`: a short list of ops such as a wrong value in place, a prototype-named
key, a misspelt key, a duplicated item, a cross-wired id). An op names its target by an index into
the document's paths, so a list replays exactly and shrinks by dropping ops. `server` also takes
`--runs` for PUT bodies and sends a fifth as many POST bodies; `pnpm run fuzz` first sends the
fixed set of about 500 bodies that replace each field of a valid answers file or change with
each odd value.

| Name | Covers |
|---|---|
| `check` | `checkDoc`, `warnDoc` and `checkFile` on mutated examples (wrong types, prototype-named keys, `{toString, valueOf}` objects, lone surrogates, unsafe paths, duplicated ids), as live objects and after JSON. Never throws, never hangs (a case over 5 seconds is cut off and reported), and a document that passes renders as a page and as markdown. |
| `misspell` | Renames a key of an example in a near-miss way (up to five spellings). A renamed required key must give exactly one "is required" error, with no knock-on errors. Each case draws one rename from all of them; `pnpm run fuzz` also tries every one first. |
| `escape` | Puts markup payloads into every string, number and boolean of the examples. None may reach the page as an element, attribute, `class`, `style` or a `</script>` break-out. |
| `server` | Starts the server and sends hostile `PUT /a/<id>` bodies, `POST /a/<id>` agent changes, prototype-named keys, raw junk and malformed URLs. Each save sends `If-Match` from a fresh `GET`; to an answers file it removed first, a save answers 200 or 400, never 5xx, and a 400 must be a deliberate rejection (not JSON, not an answers file, or another document's id) rather than an error in the handler. A change answers 200, a deliberate 400 or a missing id's 404; what it stores must pass the shape check, and sent again it must change nothing. A change and a save against a broken answers file both get 500 and leave it as it is. `parley answers` exits 0 on whatever answers file a body left. |
| `csp` | Opens a page whose document and answers file are full of `<img onerror>` payloads in Chromium and walks the threads, pop-over, finish sheet and `/f/` viewers. No payload element, no payload script, no CSP violation. Needs Playwright with Chromium: without it the run skips `csp` with a message, and fails if `CI` is set. `--runs` is the number of walks (default 1), each with one break-out shape. |

Run them after changing `check` or the guards (`check`, `misspell`), the page
escaping (`escape`, `csp`), the server (`server`), or the CSP (`csp`). A fuzzer
that fails on an input you consider valid is a finding to fix in the code or to
narrow in the fuzzer, with a reason.

## The block gallery

`pnpm run gallery` serves a development page at `http://127.0.0.1:4400/` (`--port <n>`; `0` picks a
free one). It lists every block type in the catalogue by category. Each type shows its summary, its
field table, its JSON Schema and its cases. Each case is the real page, in light and in dark side by
side, with the block's JSON beside it. It adds nothing to `parley.mjs` or to any page: the code is
`scripts/gallery.ts` and `scripts/gallery-cases.ts`, outside the bundle.

The cases are derived, never written per block: the catalogue example, the same block with a
comment, a reply, a draft and a choice (the reviewer's view), up to two blocks of that type from
`examples/`, and edge cases made from the example (24 items, very long text, empty, and a required
field removed). An edge case `check` accepts shows as a page; one it rejects shows `check`'s
messages in place of the page. A new block type with a catalogue entry and an example gets all of
these with no change to the gallery.

Editing a case's JSON runs `check` on the change (the document `check` reads, without the disk
checks for media and sources). The messages show under the editor. A valid edit is written to the
case's document, and the page re-renders in place. The gallery runs a `parley serve` on a
temporary folder and passes requests through to it; `?theme=light|dark` on a frame sets the theme
that page reads.

`tests/gallery.spec.ts` checks that every catalogue type has a section with both themes, that a
frame shows the theme it was asked for and the reviewer's comments, and that a rejected case shows
its messages and re-renders after an edit. `tests/gallery-cases.test.ts` checks the derived cases.
`PARLEY_SHOTS=<folder> npx playwright test -c tests/playwright.config.ts tests/gallery.spec.ts` saves the shots in
that folder.
