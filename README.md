# parley

parley turns a document an AI agent writes into a review page for a person. The document is JSON:
a list of typed blocks (prose, questions, schemas, diffs, diagrams, plans and more) and the
questions the agent needs answered. parley serves it as one page. The person reads it, comments on
any part and answers the questions. Their answers land in a JSON file beside the document, and the
agent reads them back and replies.

This repository is the parley plugin marketplace. It holds the built plugin for four agent
harnesses, the npm package `@osdlc/parley` and the site. The skill's `parley.mjs` is one bundled
file that runs under Node 22 or later, bun or deno, with nothing else to install.

Version 0.5.0. The plugin id is `parley@parley`.

The site, with a short deck on how a review works: <https://osdlc.github.io/parley/>. The deck in
full screen, with speaker notes on `s`: <https://osdlc.github.io/parley/slides/launch/>.

## Skills

| Skill | What it does |
| --- | --- |
| `parley` | Check, serve and render any parley document, and read the reviewer's answers back. The others use it. |
| `code-review` | Review a change (the working tree, a branch or a range) as a diff with findings on its lines. |
| `pr-review` | Review a GitHub pull request the same way, with its checks. Posts to the PR only when the reviewer says so. |
| `discuss` | Put a design question to the reviewer: options, tradeoffs, a recommendation and the decision. |
| `plan` | Write a work plan the reviewer approves or sends back before the work starts. |

In Claude Code a skill runs as `/parley:<skill>`, such as `/parley:pr-review 42`. In Pi it is
`/skill:parley-<skill>`.

## Install

### Claude Code

```sh
claude plugin marketplace add osdlc/parley
claude plugin install parley@parley
```

In a session, the same is `/plugin marketplace add osdlc/parley`, then
`/plugin install parley@parley`.

### Codex

```sh
codex plugin marketplace add osdlc/parley
codex plugin add parley@parley
```

### Cursor

Add the marketplace to your Cursor account from its git URL:

```sh
cursor-agent plugin marketplace add https://github.com/osdlc/parley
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

## Without a plugin: npm

Any agent with a shell and Node 22 or later can run parley from npm:

```sh
npm install -g @osdlc/parley@0.5.0
parley --version
```

### The page and the sidecar as libraries

The same package has two parts that import alone:

- `@osdlc/parley/page`, the front end. It checks a document and renders it as one review page,
  and runs in a browser with no server: `renderDoc(doc, undefined, { static: true })` gives a page
  that keeps the answers in the browser and exports them as the answers file.
- `@osdlc/parley/server`, the sidecar. `startServer` serves a folder of documents and saves the
  answers beside them, for a Node tool that would otherwise run `parley serve`.

```js
import { checkDoc, renderDoc } from '@osdlc/parley/page'

const problems = checkDoc(doc, doc.id) // [] when the document passes
iframe.srcdoc = renderDoc(doc, undefined, { static: true })
```

The site serves the latest browser build at <https://osdlc.github.io/parley/lib/page.js>, with a
page to try a document in the browser and the library's reference.

## What is here

| Path | What |
| --- | --- |
| `.claude-plugin/` | The Claude Code marketplace and its pack |
| `.agents/` | The Codex marketplace and its pack |
| `.cursor-plugin/` | The Cursor marketplace and its pack |
| `.pi/` | The Pi package |
| `npm/` | The npm package `@osdlc/parley`, as `npm pack` packs it; the `npm-publish` workflow publishes it |
| `THIRD-PARTY-NOTICES` | The licenses of the packages `parley.mjs` bundles; each pack has a copy |
| `site/` | The site, published from `main` |

Each release is one commit on `main`, tagged `v<version>`, with its changes in the GitHub release.
The paths above other than `site/`, the license files and this README are generated, and the next
release replaces them whole, so a hand edit there is lost. Changes to parley are made in its source
repository, which is private, and released here.

## Report problems

Report problems in this repository's issues: <https://github.com/osdlc/parley/issues>.

## License

Licensed under either of the MIT license (`LICENSE-MIT`) or the Apache License, Version 2.0
(`LICENSE-APACHE`), at your option. The packages `parley.mjs` bundles keep their own licenses,
listed in `THIRD-PARTY-NOTICES`.
