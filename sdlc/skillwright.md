---
name: parley-dev
description: >-
  The skills for working on osdlc/parley itself. They are not part of the parley plugin.
owner:
  name: osdlc
author:
  name: osdlc
build:
  destinations:
    - { root: .., target: claude }
    - { root: .., target: codex }
    - { root: .., target: cursor }
    - { root: .., target: pi }
---

The Skillwright vault for this repository's own skills. The notes under `plugins/` are the source.
`moon run :sdlc-publish` writes each skill into the folder every agent reads at the repository root
(`.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, `.pi/skills/`) and records them in
`.skillwright/manifest.json`. Those copies are committed. Never edit them by hand: change the note
here and publish again. `moon run :check` fails when a copy is out of date.
