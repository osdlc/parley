# parley

parley turns a document an AI agent writes into a review page for a person. The document is JSON:
a list of typed blocks (prose, questions, schemas, diffs, diagrams, plans and more) and the
questions the agent needs answered. parley serves it as one page. The person reads it, comments on
any part and answers the questions. Their answers land in a JSON file beside the document, and the
agent reads them back and replies.

This repository holds all of it:

- the npm package `@osdlc/parley`: the `parley` command, the local server and the review page;
- the parley skill, and the plugin built from it for Claude Code, Codex, Cursor and Pi;
- the site, with a short deck on how a review works: <https://osdlc.github.io/parley/>. The deck
  in full screen, with speaker notes on `s`: <https://osdlc.github.io/parley/slides/launch/>.

The skill's `parley.mjs` is one bundled file that runs under Node 22 or later, bun or deno, with
nothing else to install. The plugin id is `parley@osdlc`.

![The first document served as a review page](https://github.com/osdlc/parley/blob/main/packages/ts/parley/docs/guide/first-document.webp?raw=true)

## Skills

| Skill         | What it does                                                                                                    |
| ------------- | --------------------------------------------------------------------------------------------------------------- |
| `parley`      | Check, serve and render any parley document, and read the reviewer's answers back. The others use it.           |
| `code-review` | Review a change (the working tree, a branch or a range) as a diff with findings on its lines.                   |
| `pr-review`   | Review a GitHub pull request the same way, with its checks. Posts to the PR only when the reviewer says so.     |
| `discuss`     | Put a design question to the reviewer: options, tradeoffs, a recommendation and the decision.                   |
| `plan`        | Write a work plan the reviewer approves or sends back before the work starts.                                   |

In Claude Code a skill runs as `/parley:<skill>`, such as `/parley:pr-review 42`. In Pi it is
`/skill:parley-<skill>`.

## Install

### Claude Code

```sh
claude plugin marketplace add osdlc/marketplace
claude plugin install parley@osdlc
```

In a session, the same is `/plugin marketplace add osdlc/marketplace`, then
`/plugin install parley@osdlc`.

If you installed `parley@parley`, from the time parley had a marketplace of its own, move over:

```sh
claude plugin uninstall parley@parley
claude plugin marketplace remove parley
claude plugin install parley@osdlc
```

### Codex

```sh
codex plugin marketplace add osdlc/marketplace
codex plugin add parley@osdlc
```

### Cursor

Add the marketplace to your Cursor account from its git URL:

```sh
cursor-agent plugin marketplace add https://github.com/osdlc/marketplace
```

`cursor-agent` has no install command. Install `parley` in the Cursor app, which lists the plugins
of the marketplaces on your account.

### Pi

Pi installs a package from a folder. Clone this repository, then install the pack in it:

```sh
git clone https://github.com/osdlc/parley
pi install ./parley/.pi/packs/parley
```

`pi install` records the clone's path, and `pi list` shows it, so keep the clone where it is.

### Claude: the skill alone

The `parley` skill on its own, in the Agent Skills format, is attached to each release from
0.6.0 on (older releases have none) as `parley-skill.zip`:
<https://github.com/osdlc/parley/releases/latest/download/parley-skill.zip>.
In claude.ai or the Claude desktop app, open Skills under Customize
(<https://claude.ai/customize/skills>), upload the zip and turn the skill on; skills need code
execution turned on. In Claude Code, `unzip parley-skill.zip -d ~/.claude/skills/` puts it at
`~/.claude/skills/parley/`, where it runs as `/parley`. In claude.ai only `check`, `render` and the
editing commands work, since the review loop needs a local server the reviewer can reach. The zip
holds the one skill; the plugin above has the other four too.

## Without a plugin: npm

Any agent with a shell and Node 22 or later can run parley from npm:

```sh
npm install -g @osdlc/parley
parley --version
```

Or run it without installing: `npx @osdlc/parley <command>`. The package's
[README](https://github.com/osdlc/parley/blob/main/packages/ts/parley/README.md) has the first
document, the review loop and every command.

### The page and the sidecar as libraries

The same package has two parts that import alone:

- `@osdlc/parley/page`, the front end. It checks a document and renders it as one review page,
  and runs in a browser with no server: `renderDoc(doc, undefined, { static: true })` gives a page
  that keeps the answers in the browser and exports them as the answers file.
- `@osdlc/parley/server`, the sidecar. `startServer` serves a folder of documents and saves the
  answers beside them, for a Node tool that would otherwise run `parley serve`. `createHandler`
  mounts the same routes under a path in your own server.

```js
import { checkDoc, renderDoc } from '@osdlc/parley/page'

const problems = checkDoc(doc, doc.id) // [] when the document passes
iframe.srcdoc = renderDoc(doc, undefined, { static: true })
```

The site serves `page.js` from the published npm package at
<https://osdlc.github.io/parley/lib/page.js>, with a page to try a document in the browser and the
library's reference.

## What is here

| Path                     | What                                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `packages/ts/parley/`    | The source of `@osdlc/parley`: the CLI, the local server, the page and the block types, with their tests, docs and examples |
| `plugin/plugins/parley/` | The hand-written skill notes and the plugin note. The plugin packs are built from them and the package                   |
| `.claude-plugin/`        | The Claude Code pack and its manifest (generated)                                                                          |
| `.agents/`               | The Codex pack and its manifest (generated)                                                                                |
| `.cursor-plugin/`        | The Cursor pack and its manifest (generated)                                                                               |
| `.pi/`                   | The Pi package (generated)                                                                                                |
| `THIRD-PARTY-NOTICES`    | The licenses of the packages `parley.mjs` bundles; each pack has a copy                                                   |
| `site/`                  | The site, published from `main`                                                                                           |
| `.github/`               | The gate that runs on every pull request, the release workflow, and the issue and pull request templates                 |

The generated packs and `THIRD-PARTY-NOTICES` are written by a release and replaced whole by the
next one, so a hand edit there is lost. Change the skill notes or the package instead.

Each release of the package is a git tag, `@osdlc/parley@<version>`, with a GitHub release that
holds its changelog section. The plugin packs carry the same version. Releases are cut from `main`
with [Changesets](https://changesets.dev), and the package goes to npm with provenance.
The `marketplace` workflow then opens a pull request that lists the release in
[osdlc/marketplace](https://github.com/osdlc/marketplace), which holds all the osdlc plugins and
copies the packs from this repository. The marketplace manifests here stay as its input, and so
that `parley@parley` installs made before then keep working.

## Contributing

Pull requests and issues are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how to set up a
checkout, run the gate and open a pull request. [AGENTS.md](AGENTS.md) holds the rules for coding
agents working here. [ROADMAP.md](ROADMAP.md) says where parley is going and what is being built
now.

Report problems in this repository's issues: <https://github.com/osdlc/parley/issues>. Report a
security problem privately, as [SECURITY.md](SECURITY.md) says.

## License

Licensed under either of the MIT license ([LICENSE-MIT](LICENSE-MIT)) or the Apache License,
Version 2.0 ([LICENSE-APACHE](LICENSE-APACHE)), at your option. The packages `parley.mjs` bundles
keep their own licenses, listed in `THIRD-PARTY-NOTICES`.
