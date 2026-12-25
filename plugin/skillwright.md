---
name: parley
description: >-
  The parley plugin: typed review documents for an agent and a person, served as one page, with
  the reviewer's answers in a JSON file the agent reads back.
owner:
  name: osdlc
author:
  name: osdlc
---

The root file for the parley plugin's vault. `scripts/build-packs.ts` builds it into `packs/`.
osdlc/marketplace copies the packs and parley's entry in each manifest from there, and people install
`parley@osdlc` from it.

The name here is only for trying local packs: `claude plugin marketplace add ./packs`, then
`parley@parley`. It is not `osdlc`, because Claude Code keeps one marketplace per name, and adding
the local one would replace the real one and break every other osdlc plugin.
