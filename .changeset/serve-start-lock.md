---
'@osdlc/parley': patch
---

Fixed: two `parley serve` commands started for one folder at the same moment no longer start two servers now and then. The second prints the link of the first, as it does when the first already runs.
