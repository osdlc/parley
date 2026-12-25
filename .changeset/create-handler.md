---
'@osdlc/parley': minor
---

Added: `createHandler({ dir, base })` in `@osdlc/parley/server`: the server's routes without a listener, to mount under a path such as `/parley` in your own HTTP server. The pages, their calls and their links stay under the path (`RenderOptions.base`). The host owns the bind, and with `token` set the Host check; without a token only loopback host names are answered. No server record is written, network sharing is off, and project files are served only when `root` is given. The token is also taken as `Authorization: Bearer <token>`.
