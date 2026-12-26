---
'@osdlc/parley': patch
---

Fixed: on a canvas, an open conversation or contents panel makes room beside the plane in every mode (pinned below 1000 px, Rail and Hover at any width), so it never covers cards the reader cannot reach, and the banners over the plane, the how-to strip among them, end where the panel starts. Before, a floating panel opened over the plane and hid the cards under it. A floating conversation is now only as tall as what it holds, up to the bottom of the plane.

Fixed: a block with no title goes by its first words in the conversation's item line, the contents and every other place that names it, as the contents' own row for it does. Before, a prose block with no title was called "prose", and the contents showed a fold named "prose" over its one row.
