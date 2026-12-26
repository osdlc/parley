---
'@osdlc/parley': patch
---

Fixed: long inline code no longer reaches a few pixels past its column, or makes a thread scroll sideways, where a line of it breaks.

Fixed: when a document is left half written and cut before its blocks, the open page keeps its last version and says it cannot load the new one. Before, the server treated the file as something other than a document and the page said nothing.
