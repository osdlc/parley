---
'@osdlc/parley': patch
---

Fixed: `parley.mjs` in the plugin packs is no longer an executable file, so the Version Packages pull request, which is committed through the GitHub API, can be opened: its commit step refuses an executable file. The skill runs it as `node parley.mjs`, so nothing changes for an install.
