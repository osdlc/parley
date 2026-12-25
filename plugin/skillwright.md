---
name: osdlc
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
`parley@osdlc` from it. The name here is that marketplace's, so a pack tried from `packs/` has the same
id.
