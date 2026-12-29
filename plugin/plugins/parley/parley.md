---
name: parley
description: "Review pages for agent work: write a parley document, serve it, and read the reviewer's answers back."
version: 0.10.1
license: MIT OR Apache-2.0
keywords:
  - review
  - agent
  - questions
  - diff
---

The core skill is `/[[skills/parley/parley]]`. It turns a JSON document of typed blocks and
questions into a review page, serves it, and reads the reviewer's comments and answers back. The
skill's peer `parley.mjs` is one bundled file that runs under bun, node 22+ and deno with no
dependencies.

Four skills write a parley page for one job each, then run the parley loop:
`/[[skills/code-review/code-review]]` and `/[[skills/pr-review/pr-review]]` review a change,
`/[[skills/discuss/discuss]]` settles a design question, and `/[[skills/plan/plan]]` gets a plan
approved.
