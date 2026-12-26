---
'@osdlc/parley': patch
---

Fixed: a page that loads while its server does not answer says it is offline and sends its answers once the server is back. It used to act as a static page until a reload. A folder served through a symbolic link gets a new id once, so unsent edits a browser kept for it before this version are not sent.
