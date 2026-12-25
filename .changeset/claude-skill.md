---
'@osdlc/parley': minor
---

Added: a Claude skill bundle. `pnpm run claude-skill` writes `build/claude-skill/parley/`, the skill in the Agent Skills format with `parley.md` rendered as `SKILL.md`, and `parley-skill.zip`, for an upload to claude.ai or an unzip into Claude Code's skills folder. The build checks the frontmatter, the zip and that `parley.mjs` runs from the unpacked folder.
