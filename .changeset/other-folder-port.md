---
'@osdlc/parley': patch
---

Fixed: a page left open while `parley serve` for another folder takes its port no longer reads or saves answers there. It says that it can't reach the server, keeps its edits in the browser, and saves them once its own server is back.
