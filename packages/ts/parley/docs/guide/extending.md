# Extending parley with block types

How a block type is built, and how a project adds its own without forking parley. The
[README](../../README.md#extension-blocks) has the short version. [blocks.md](blocks.md) is the field
reference for the built-in types.

**Repo extensions are experimental.** They are off unless a person sets
`PARLEY_EXPERIMENTAL_EXTENSIONS=1`, and even then a config loads only after a person trusts it
with `parley trust`. The config format, the trust record and the API passed to a module may change
or go in any release.

## The block lifecycle

Every block type, built-in or added, is one `defineBlock` call. `defineBlock` checks the
definition and throws a message naming the type when a field is wrong. `registerBlock` adds it to
the registry. From then on every command reads it from there.

| Field | Required | What reads it |
|---|---|---|
| `type` | yes | The `type` a document names: lower-case words joined by `-`, such as `gauge-strip`. A type that is taken is refused. |
| `category` | yes | `parley blocks` groups types by it. One of the eight in `src/blocks/taxonomy.ts`. |
| `tags` | yes | `parley blocks search tag:<name>`. Each from the closed list in `src/blocks/taxonomy.ts`. |
| `summary` | yes | One line: `parley blocks` lists it, and `parley block <type>` opens with it. |
| `example` | yes | A small valid block of the type. `parley block <type>` prints it, and it must pass `check`. |
| `shape` | yes | The fields beyond `id`, `type`, `title` and `source`. `check` walks the block against it first, and `parley schema` builds the type's JSON Schema from it. An unknown key is a warning. |
| `check(b, at, ctx)` | yes | What the shape cannot say: references, enums, counts. Runs in `check` only once the shape passes. Returns messages, each starting with `at`. |
| `warn(b, at, ctx)` | no | Problems that do not fail `check`. Runs once `check` passes. |
| `render(b, ctx)` | yes | The page. Returns `{ left, sections }`: `left` is the HTML in the reading column, and `sections` lists the items a reviewer can comment on, each with an `id`, a `title` and `html` (the item's detail, empty when the reading shows it in full). `serve` and `render` call it. |
| `markdown(b, ctx)` | yes | The markdown export (`render --format markdown`, Export on the page). |
| `heading(b)` | no | The markdown export's heading when the block has no `title`. |
| `css` | no | Styles added to a page only when the block is on it. A string, or a function of the block that returns the styles it needs. |
| `nodeIds(b, ctx)` | no | Ids the block owns beyond its sections, so `check` can keep ids unique and resolve `about`. |
| `questions(b)` | no | Questions the block places in the reading column. They count with the document's. |
| `exampleQuestions` | no | Questions the `example` names, so the example passes `check`. |
| `notes` | no | The field reference words: `about`, a line per field in `fields`, and `enums`. `parley block`, `parley block --field` and `parley schema --md` print them. A built-in block keeps them in `src/lib/reference-notes.ts` instead. |

`ctx.doc` is the whole document, for a block that names another item or a question.

The block gallery (`npm run gallery`) shows the built-in types only. It does not load a repo's
config.

## The registry

`src/blocks/registry.ts` holds every registered definition, in registration order. The built-in
blocks register from `src/blocks/index.ts` when parley loads. The catalogue (`parley blocks`,
`parley block`), the schema, the field reference, `check` and the renderers all read the same
objects, so a type is everywhere as soon as it is registered. A type registered twice is an error,
so an added block cannot replace a built-in one.

## Two ways in

- **A program that uses the library.** `import { defineBlock, registerBlock } from '@osdlc/parley'`
  and register the block before you check or render. It needs no opt-in and no trust, and the CLI
  never does it for you; the API itself is experimental (see Stability in the README).
- **A repo config (experimental).** List modules in `parley.config.json`. With
  `PARLEY_EXPERIMENTAL_EXTENSIONS=1` set, and the config trusted, the CLI imports them before the
  commands that read or draw documents.

## The config

```json
{ "blocks": ["./blocks/gauge.mjs"] }
```

`blocks` is a list of module paths, relative to the config. Each module must sit in a subfolder of
the config's folder, such as `blocks/`, never beside the config or outside its folder.

The CLI looks for the config from the document's folder (or the folder a command is given) up to
the first folder that holds `.git`. It never reads a config in or above your home folder. With no
`.git` on the way it looks in the document's folder, then in the working directory.

These commands load the modules before they run: `check`, `render`, `serve`, `new`, `get`, `set`,
`add`, `remove`, `move`, `apply`, `answers`, `blocks`, `block` and `schema`. `status`, `open`,
`stop`, `me`, `trust` and `help` never do. Before the first import a command prints the config path
and its modules on stderr. A running `serve` keeps the modules it loaded when it started; stop it
and serve again after a change.

## The module

A module's default export is a definition, a list of them, or a function that takes the extension
API and returns either. The function form lets a module use parley's helpers without importing
parley.

The `ExtensionApi` passed to the function holds:

- `defineBlock`: the same function the built-in blocks use.
- `escapeHtml`: escapes text for HTML. Use it on every document value `render` writes.

After a module loads, the loader checks that each definition's `example` passes `check`. If any
module fails (it throws, its definition is bad, its type is taken, or its example fails), the
registry goes back to the built-in blocks and the command exits 1 with a message naming the module.
What the module did when it ran, such as writing a file, is not undone.

## Trust

Importing a module runs its code with your rights. So a config loads only after a person trusts
it, like `direnv allow`:

```sh
parley trust [folder]           # trust the config found from the folder, after reading it
parley trust --list             # the trusted configs: trusted, changed or missing
parley trust --revoke [folder]  # forget it
```

What it covers:

- The record holds one hash over the config and every file in each module's folder (by path,
  length and sha256), `node_modules` skipped. An edit to any of them, a helper a module imports
  included, needs trust again. Until then commands load nothing and say the config changed.
- The hash is taken again just before the import, so a change between the check and the load
  refuses it.
- A link in a module folder that points outside it or into `node_modules`, a file that imports a
  relative path into `node_modules`, and a folder of more than 1000 files or 32 MB are refused.
- The record lives in `$XDG_STATE_HOME/parley/trust.json` (default `~/.local/state`), mode 0600 in
  a 0700 folder, keyed by the config's real path. A trust file that does not parse, that others can
  write or own, or that sits inside the config's repo is not used, and `trust` refuses to write it.
- Two `parley trust` runs at once take turns on a lock, so neither record is lost.

What it does not cover:

- A package a module imports by name, from `node_modules`.
- A file outside the module's folder that it imports by a `../` path. Keep a module's imports in
  its folder.
- A write in the moment after the second hash and before the import.
- Anything the module does once it runs.

Without trust, a command imports nothing and prints one line on stderr naming the config and the
`parley trust` command. The custom types are then unknown: a document that uses one fails `check`
and does not render, and a document without one works as usual. Nothing prompts, so a command an
agent runs never waits. **An agent never runs `parley trust`**, never edits the trust file and
never changes `XDG_STATE_HOME`. It reports the line to a person and stops.

`PARLEY_NO_EXTENSIONS=1` (or `true`) loads nothing and prints nothing, whatever else is set.

## Constraints

- **No client script.** The page's script policy allows only the page's own script, by hash. A
  block is drawn on the server; it cannot ship JavaScript to the page.
- **Render output is trusted.** Parley does not escape what `render` returns. Escape every
  document value with `escapeHtml`. A served page has a script policy; a page written with
  `render --out` has none, so injected markup would run there.
- **Sizes scale.** The reader's Settings scale text and spacing, so parley rewrites a block's `css`
  when it builds the page: a `px` font size becomes `rem`, and a `px` padding, margin or gap becomes
  a multiple of the spacing unit `--su`. Other `px` values (widths, borders, heights, line heights)
  do not scale. Write sizes in `px` and leave the rest to parley. Use the page's colour tokens so
  both themes work, and never write page-wide rules.
- **Closed lists.** `category` and every tag must come from `src/blocks/taxonomy.ts`. A new one is
  a change to parley.
- **Size budget.** Extension code is not in `parley.mjs`, so it does not count against the plugin
  size budget (`scripts/size-budget.ts`). Its `css` does count in each page that uses the block.
- **Someone without the extension.** A rendered or served page is plain HTML and opens anywhere. A
  document that uses the type fails `check` where the extension is not loaded. Nothing draws a
  fallback for it.

## A worked example

The tests load this example end to end: `tests/fixtures/extension/` in the package
(`tests/extension.test.ts`).

The project:

```text
my-project/
  .git/
  parley.config.json
  blocks/gauge.mjs
  docs/gauge-demo.json
```

`parley.config.json`:

```json
{ "blocks": ["./blocks/gauge.mjs"] }
```

`blocks/gauge.mjs`, one value drawn against a maximum:

```js
export default ({ defineBlock, escapeHtml }) =>
  defineBlock({
    type: 'gauge',
    category: 'data',
    tags: ['numbers', 'status'],
    summary: 'One value drawn against a maximum, as a bar.',
    example: { id: 'cpu', type: 'gauge', label: 'CPU', value: 40, max: 100 },
    shape: { label: 'string', value: 'number', 'max?': 'number' },
    notes: {
      about: 'One measured value drawn against a maximum.',
      fields: {
        label: 'What is measured.',
        value: 'The measured value.',
        max: 'The top of the scale. Default 100.',
      },
    },
    check: (b, at) => (b.value > (b.max ?? 100) ? [`${at}: \`value\` is above \`max\``] : []),
    render: (b) => ({
      left: `<div class="gauge" data-node="${escapeHtml(b.id)}"><span>${escapeHtml(b.label)}</span><meter value="${escapeHtml(String(b.value))}" max="${escapeHtml(String(b.max ?? 100))}">${escapeHtml(String(b.value))}</meter></div>`,
      sections: [{ id: b.id, title: b.title ?? b.label, html: '' }],
    }),
    markdown: (b) => `${b.label}: ${b.value} of ${b.max ?? 100}`,
    css: '.gauge{display:flex;gap:.5rem;align-items:center}',
  })
```

`docs/gauge-demo.json` uses it:

```json
{
  "id": "gauge-demo",
  "title": "Gauge demo",
  "created": "2026-10-22",
  "blocks": [{ "id": "cpu", "type": "gauge", "label": "CPU", "value": 40 }]
}
```

Without the opt-in, `check` notes the config and fails on the type:

```text
$ parley check docs/gauge-demo.json
parley: repo extensions are experimental and off; not loading /…/my-project/parley.config.json (…)
docs/gauge-demo.json: 1 problem
  - blocks[0] (gauge cpu): unknown type "gauge"; use one of: prose, heading, …
```

A person reads the config and `blocks/`, then trusts it and opts in:

```text
$ parley trust
trusted /…/my-project/parley.config.json: ./blocks/gauge.mjs
$ export PARLEY_EXPERIMENTAL_EXTENSIONS=1
$ parley check docs/gauge-demo.json
parley: loading ./blocks/gauge.mjs from /…/my-project/parley.config.json (experimental); extension code runs with your rights
docs/gauge-demo.json: ok
```

Now `parley blocks data` lists `gauge`, `parley block gauge` shows its fields and notes,
`parley render docs/gauge-demo.json --format markdown` writes `CPU: 40 of 100`, and `parley serve`
draws the meter with the `.gauge` styles on that page only. Edit `blocks/gauge.mjs` and the next
command says the config changed since it was trusted; run `parley trust` again after reading the
change.
