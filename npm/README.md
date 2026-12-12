# @osdlc/parley

Parley turns a JSON document that an AI agent writes into a review page for a person. The person
reads the page, comments on any part of it and answers the agent's questions. Their answers land in
a JSON answers file beside the document. The agent reads that file, replies and revises the
document, and the open page updates in place.

A document is a list of blocks: prose, questions, schemas, diffs, diagrams, plans, live Storybook
stories and more. Authoring is free-form. One long `prose` block works as well as many typed
blocks. Use the blocks that fit what you want to say.

## Install

Parley needs Node 22 or later. The package has no runtime dependencies.

```bash
npm install -g @osdlc/parley
parley --version
```

Or run it without installing: `npx @osdlc/parley <command>`.

## Your first document

Save this as `docs/parley/pick-a-cache.json`. The file name, without `.json`, must match `id`.

```json
{
  "id": "pick-a-cache",
  "title": "Which cache should the orders API use?",
  "created": "2026-10-18",
  "blocks": [{ "id": "why", "type": "prose", "text": "Order reads take 900 ms at peak." }],
  "questions": [
    {
      "id": "cache",
      "prompt": "Which cache should we use?",
      "kind": "single",
      "recommended": "redis",
      "options": [
        { "id": "redis", "title": "Redis", "detail": "We already run it for sessions." },
        { "id": "memory", "title": "In-process memory", "detail": "Each server keeps its own copy." }
      ]
    }
  ]
}
```

Check it, then serve the `docs/parley` folder:

```bash
parley check docs/parley/pick-a-cache.json
parley serve
```

Open `http://127.0.0.1:4321/d/pick-a-cache`:

![The first document served as a review page](docs/screenshots/readme/first-document.webp)

Every block type and field is in [docs/blocks.md](docs/blocks.md), each with a small example that
passes `check`. `parley blocks` lists the block types by category, and `parley block <type>` shows
one with a minimal example. `parley schema <type> --md` prints one block type's section.
[`examples/`](examples/) holds larger documents to start from.

## The review loop

1. **The agent writes a document** in `docs/parley/<id>.json` (`parley new <id>` starts one) and
   runs `parley check` on it.
2. **The agent starts a listener**: `parley answers <id> --wait` in the background. It exits when
   the reviewer sends something. `parley open <id>` prints the page link to give the reviewer, and
   `parley status` shows who each document waits on.
3. **The reviewer reviews** the page that `parley serve` serves. They comment on items, answer the
   questions and press **Finish review** to give a verdict: Approve or Request changes.
4. **The agent reads the answers** with `parley answers <id>` and replies in a thread:
   `parley answers <id> --reply <thread id> --text "…"`.
5. **The agent revises** the document with `parley set`, `add`, `remove` and `move`, and raises its
   `revision`. The open page updates in place. Answers stay, because they key on item ids.
   `parley answers <id> --new-round` starts the next round.

## Commands

Bare `parley` prints the commands in six groups (find, write, review, setup, share, help), one line
each, and a next step; setup holds the experimental `trust`. `parley <command> --help` lists a command's flags. Every command takes `--json` and
prints one object with `v`, `ok`, `command`, `warnings`, `next` and `error` beside its own fields.
Text output ends with `next:` hints, on stderr when stdout is data for a file or a pipe;
`PARLEY_HINTS=0` turns them off. `parley help json` says more.

The edit commands (`set`, `add`, `remove`, `move`, `apply`) each change a document by item id. The
result must pass `check`, media and sources included, or nothing is written; a field `check` does
not know is refused unless `--force`. Each command holds a lock on the document (`<id>.json.lock`)
while it reads, applies, checks and writes, so two edit commands at once run one after the other.
The file is replaced by temp file and rename, so a running `parley serve` reads the old document or
the new one and the open page updates in place. A hand edit that lands while a command runs is
caught if it lands before the write's compare; then nothing is written and the command says to run
it again. Every edit rewrites the whole file as two-space JSON, so lines the edit did not touch can
change layout (a short array on one line becomes one entry per line).

| Command | What it does | Exit codes |
|---|---|---|
| `parley new <id> [dir]` | Writes the smallest document that passes `check` to `dir/<id>.json` (default `docs/parley`): the id, a title (`--title`, else the id as words), today's date and one prose block to replace. Never overwrites a file. | `0` ok, `1` the file exists or cannot be written, `2` usage |
| `parley get <doc> [<item>]` | Reads a document by item id. `<doc>` is a path, or an id in `docs/parley`; `<doc>#<item>` names both. With no item, the outline: each block with what it holds. With an item, its fields, parent, children, siblings and threads. An item may carry a field path after a `.`: `orders.status.purpose` is item `orders.status`, field `purpose` (the longest prefix that is an id wins), and `options[db].title` picks a list entry by id. `--depth n` opens n levels of children, `--around n` lists n siblings each side with their summaries, `--field <path>` prints one field as plain text, `--threads` adds the item's threads. `parley help ids` says more. | `0` ok, `1` no such document, item or field, `2` usage |
| `parley set <doc> <item> <path>=<text>…` | Sets fields of one item: `<path>=<text>` sets text, `<path>:=<json>` sets a JSON value (`tags:='["a"]'`). The path may go deeper (`anchor.exact`) and pick a list entry by id (`options[db].title`). An id never changes. A field `check` does not know is refused unless `--force`. | `0` written, `1` refused (unknown item or field, an id, the result fails `check`), `2` usage |
| `parley add <doc> --in <item> <path>=<v>…` | Adds a block (`--in <doc id>`), a question (`prompt` set, or `--list questions`) or an item inside `<item>`, from pairs (`anchor.exact=x` nests) or `--from <file>` (`-` is stdin). `--after` or `--before <item>` places it; else it goes last. `--list <field>` names the list when the item has several. With no `id`, one is made from the title (`-2` on a clash) and printed. An id the answers file still holds comments or answers on is refused unless `--force`. | as `set`; also `1` when the id is taken |
| `parley remove <doc> <item>` | Removes an item and everything inside it. Refuses one that has comments or answers, or holds one that does, unless `--force`; so does an answers file that does not read. | as `set` |
| `parley move <doc> <item>` | Moves an item `--after <item>`, `--before <item>`, or last `--in <item>` (into the list of the same name when it has one). | as `set` |
| `parley apply <doc> <ops.json>` | Applies a JSON list of ops (`doc.set`, `doc.add`, `doc.move`, `doc.del`, the shapes `parley help ids` prints), each on the result of the one before, checked once and written once. For edits that pass `check` only together, such as a step's text and its anchor. `-` reads stdin; `--force` as in `remove`. | as `set`; `1` names the op that failed (`error.op`, from 0) |
| `parley check <doc.json>…` | Checks documents: fields, ids, anchors, references and media. Prints `ok` or the problems for each file. `--export <file.md>` (one document) also checks that a saved markdown export still matches it. Warns on an id with whitespace or any of `# [ ] : =`, which break CLI addresses and links. `--json` prints one object with a `files` list. | `0` all pass, `1` a document has problems, `2` usage |
| `parley serve [dir]` | Serves every document in `dir` (default `docs/parley`) on `127.0.0.1:4321`, watches the folder, and saves answers beside each document. Given a markdown file instead (`parley serve notes.md`), serves that file as a page with comments, its answers in `<id>.answers.json` beside it (document mode, [server.md](docs/server.md)). Flags: `--port`, `--host`, `--root`, `--storybook`, `--json` (one object once the server is up: `url`, `dir`, `root`, `documents`). A server already running for the folder is reused: `serve` prints its link (`reused: true`) and exits 0. | Runs until stopped. `1` it could not start, `2` usage |
| `parley open <doc>` | Prints the page link for a document on the running server for its folder (`<doc>` is a path, or an id in `docs/parley`); the link carries the token of a server on the network. `--launch` also opens it in the default browser. With no server it says so and hints `parley serve`. | `0` ok, `1` no such document or no server, `2` usage |
| `parley status [dir] [--all\|--machine]` | Lists the running servers (link, folder, pid), the documents each serves and who each waits on: `agent` (a send has no reply, or changes were requested and no new round started), `reviewer` (with how many questions are answered and whether an agent listens), or `finished` (approved). Shows the servers for this checkout, or for `dir`. `--all` is the same as the default; `--machine` shows every server on the machine. A server is in this checkout when its folder's nearest git root is the working directory's nearest git root, so a nested worktree or repository is not; with no git root, only the server for the working directory itself is. The text output names the scope on stderr. `--json` names the `scope` used (`checkout`, `folder` or `machine`). Never prints a token. Each `--json` document carries `unreplied`, `answered`, `questions`, `unread` (agent replies the reviewer has not seen) and `listening` beside the phrase. A record whose port is not a parley server is ignored with a warning. | `0` ok, `2` usage |
| `parley stop [dir] [--all\|--machine]` | Stops the server for `dir` (default `docs/parley`; unlike `status`, not the whole checkout) with SIGTERM, after the recorded port answers as a parley server with that pid. A record whose pid is something else is removed and not signalled, with a warning and exit 0. If the port gives no answer, nothing is signalled or removed and the exit is 1. `--all` stops every server in this checkout (same rule as `status`: nested worktrees and repositories are other checkouts; with no git root, only the server for the working directory itself), never one in another checkout; `--machine` stops every server on the machine. Neither takes a folder, and they cannot be combined. If one cannot be stopped, `--json` still lists the ones that were, and names the `scope` used. With none running it says so and exits 0. | `0` ok, `1` a server did not stop, `2` usage |
| `parley render <doc.json>` | Writes one document as a static HTML page, or as markdown with `--out x.md` or `--format markdown`. With `--json` and no `--out` the page is the `content` field. | `0` ok, `1` the document cannot be drawn, `2` usage |
| `parley answers <id> [dir]` | Prints the reviewer's answers. `--wait` blocks until the next send; `--notify <cmd>` runs a command on each send; `--reply`, `--ack`, `--unack`, `--new-round` and `--mark-read` write to the answers file. `--json` (or `--output json`) keeps the digest fields at the top level and adds the envelope's; with `--wait` it prints one object per send. | `0` ok, `1` failed (no such document, a write failed), `2` usage, `10` `--wait --timeout` ran out |
| `parley blocks [category]` | Lists the block categories with their types, or one category's types with a line each. `parley blocks search <text>` or `search tag:<name>` (also `--tag <name>`) lists the types that match. Every output ends with `next:` hints (stderr when stdout is data; `PARLEY_HINTS=0` turns them off). `--json` prints one object with `v`, `ok`, `command`, `warnings`, `next`, `error` and the command's own fields; a usage error with `--json` prints the same envelope with `ok: false` and exit `2`. | `0` ok, `1` unknown category or tag, `2` usage |
| `parley block <type>` | Shows one block type: category, tags, what it is for, its fields and a minimal example that passes `check`. `--field <path>` explains one field and names the fields inside it, one level at a time (`--field phases.workstreams` goes down); `--example` prints the full example; `--schema` prints the type's JSON Schema. The example in the default output is one compact line per item. Same hints and `--json` as `blocks`. | `0` ok, `1` unknown type or field, `2` usage |
| `parley schema [name] [--md]` | Prints the JSON Schema of a document, or of one block type. `--md` prints the field reference as markdown: with no name an index of parts and block types, with a name its section. With a block type it prints `also: parley block <type>` to stderr. | `0` ok, `2` usage or an unknown name |
| `parley trust [folder]` | Experimental. Trusts the extension blocks that the `parley.config.json` found from `folder` (default `.`, or the file itself) names, so commands load them when `PARLEY_EXPERIMENTAL_EXTENSIONS=1` is set. `--list` lists the trusted configs as `trusted`, `changed` or `missing`; `--revoke [folder]` forgets one. Imports nothing. A person runs it, never an agent. See Extension blocks. | `0` ok, `1` no config, a bad config, nothing to revoke, or a trust file that cannot be used, `2` usage |
| `parley store [--port <n>]` | Experimental. Holds documents and answers files in memory and prints `PARLEY_STORE=<url>`. With that variable set, `new`, `get`, `set`, `add`, `remove`, `move`, `apply`, `check` and `answers` read and write through the store instead of disk, so an agent given only the CLI has no document file to read. Writes are compare-and-swap. `answers --wait` and `--notify` are refused, since they watch files. Everything is gone when it stops. | `0` stopped, `1` cannot listen, `2` usage |
| `parley help [topic]` | Teaches one topic: `concepts`, `ids`, `loop`, `writing`, `answers`, `json`, `trust`, or `glossary [word]`. With no topic, lists them. `answers` and `glossary` read `answers.md` and `glossary.md` from beside the bundle. | `0` ok, `1` unknown topic or word, `2` usage |
| `parley --version` | Prints the version. | `0` |

A markdown export opens with a short YAML header (`type`, `id`, `title`, `created`, `source`,
`hash`) for docs tools that index files by it. Strip it before pasting the export into a PR or a
README. `source` is the JSON file and `hash` a content hash of it.

Each block, question and item the block holds ends in an invisible `<!-- parley:item <id> -->`
comment, on GitHub too. The id is the one `parley get <doc> <id>` and the edit commands take, so any
line of the export maps back to its JSON node. A block and a question also carry `hash=<12 hex>`,
the hash of its JSON. `parley check <doc.json> --export <file.md>` compares a saved export with its
document and fails on an id that is not in the JSON, an item missing from the export, a block or
question whose JSON changed, or a changed document hash; `parley render` warns when it replaces an
export that had drifted. Ids do not change when blocks move or are retitled. Text from the document
is escaped, so a title or reason with `*`, `|` or `<` shows as written. Prose fields stay
markdown, with a live `<` escaped and a `javascript:` link reduced to its text.

`serve` binds to loopback. The page's **Share** button opens it to your network behind a token in
the link it shows, and **Stop sharing** closes it; `--host 0.0.0.0` does the same from the start,
with the token printed in the link. It serves the files git lists for the checkout at `/f/`, so pages can link to source. See
[docs/server.md](docs/server.md) for what it serves, the token and the content security policy.

## Library

The same operations are importable:

```js
import { readFileSync } from 'node:fs'
import { checkDoc, renderDoc, renderMarkdown, startServer } from '@osdlc/parley'

const doc = JSON.parse(readFileSync('docs/parley/pick-a-cache.json', 'utf8'))
const errors = checkDoc(doc, 'pick-a-cache') // [] when the document passes
const html = renderDoc(doc) // one self-contained page
const md = renderMarkdown(doc)
const server = startServer({ dir: 'docs/parley', port: 4321 })
```

| Export | What it is |
|---|---|
| `checkDoc(doc, fileStem?)` | The problems `check` reports, as strings. Empty when the document passes. |
| `renderDoc(doc)` | The page, as one HTML string. |
| `renderMarkdown(doc, { source? })` | The markdown export, with item ids. |
| `applyOps(doc, ops)` | Applies edit ops (`DocOp`: `doc.set`, `doc.add`, `doc.move`, `doc.del`) to a copy of the document. Returns `{ ok: true, doc, results, warnings }`, or `{ ok: false, op, code, message }` when an op is refused or the result fails `check`. |
| `indexItems(doc)` | Every item in a document: id, kind, parent and JSON path, by id and by parent. |
| `compose(doc)` | The page's parts before they are joined into HTML. |
| `startServer(options)` | Starts the server. `await server.ready` gives the port; `server.close()` stops it. |
| `emptyAnswers`, `allQuestions`, `sentItems`, `digest`, `addReply` | Read and change an answers file in memory. |
| `BLOCKS`, `blockModule(type)` | The block types, each with its checker and renderers. |
| `defineBlock(def)`, `registerBlock(def)` | Declare a block and add it to the registry. See Extension blocks. |
| `main(argv, ctx)` | The CLI, with its output streams passed in. |

Two parts of the package import alone:

- **`@osdlc/parley/page`**, the front end: `checkDoc`, `renderDoc`, `renderMarkdown`, `compose`,
  `applyOps`, `indexItems`, the answers helpers and the block registry, the rows above without
  `startServer` and `main`. It is built for the browser: one ES module, `dist/page.js`, with no
  import, that also runs under node and bun. `renderDoc(doc, undefined, { static: true })`
  draws a page that never calls a server: the reviewer's answers stay in the browser and
  **Export** gives them as the answers file. A page opened from a file acts the same way.
- **`@osdlc/parley/server`**, the sidecar: `startServer` and its types, for a Node tool that serves
  a folder of documents and collects answers beside them, in place of running `parley serve`.

```js
// In a browser, or any bundler: no server needed.
import { checkDoc, renderDoc } from '@osdlc/parley/page'

const problems = checkDoc(doc, doc.id)
iframe.srcdoc = renderDoc(doc, undefined, { static: true })
```

A document's media and source excerpts need files on disk, which a browser does not have: `checkDoc`
does not look for them, and a page rendered there shows a step's source as a link, not its lines.

TypeScript types ship with the package: `ParleyDoc`, `Block`, `Question`, `Answers` and the rest.
The package is ESM-only: use `import`, not `require`. From a CommonJS TypeScript project under
`module: node16` or `nodenext`, `import` fails with TS1479; use a dynamic `import()` or an `.mts`
file.

## Extension blocks

Every block type, built-in or added, is one `defineBlock` call. A program that uses the library can
`import { defineBlock, registerBlock } from '@osdlc/parley'` and register its own block before it
checks or renders.

A repo can add block types without forking parley by listing modules in `parley.config.json`. This
is **experimental and off by default**. With it off, a command that reads documents and finds a
config prints one line on stderr and goes on with the built-in blocks, so a custom type fails
`check` as unknown:

```text
parley: repo extensions are experimental and off; not loading /path/to/parley.config.json (a person can opt in with PARLEY_EXPERIMENTAL_EXTENSIONS=1; see parley help trust)
```

A person turns loading on with `PARLEY_EXPERIMENTAL_EXTENSIONS=1`. Even then a config loads only
after a person has read it and its modules and run `parley trust`, because a module runs with your
rights; an edit to any of them needs trust again. An agent never runs `parley trust`.
`PARLEY_NO_EXTENSIONS=1` loads nothing, whatever else is set.

[docs/extending.md](docs/extending.md) covers the block lifecycle, the config, the module API, what
trust covers and what it does not, the limits a block works within (no client script, escape with
`escapeHtml`, sizes in `px`), and a worked example.

## The answers file

The page saves to `<id>.answers.json` beside the document. It holds the verdict, the comments with
their threads, and the chosen options. [docs/answers.md](docs/answers.md) says what the page shows,
when an answer reaches the agent, and every field in the file. Only one process writes the file at
a time; [docs/server.md](docs/server.md) says how.

## More

- [docs/glossary.md](docs/glossary.md): the words parley uses, and what each one means.
- [docs/design.md](docs/design.md): why the page and the answers file work the way they do.
- The changes in each version: the [releases](https://github.com/osdlc/parley/releases).

## Licence

Dual-licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), at your option.
