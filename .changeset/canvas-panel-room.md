---
'@osdlc/parley': patch
---

Fixed: on a canvas, an open conversation or contents panel makes room beside the plane in every mode (pinned below 1000 px, Rail and Hover at any width), so it never covers cards the reader cannot reach, and the banners over the plane, the how-to strip among them, end where the panel starts. Before, a floating panel opened over the plane and hid the cards under it. Where the two panels together would leave the plane too narrow to read, opening one closes the other, as on a phone, and a window that narrows with both open closes the contents. A floating conversation is now only as tall as what it holds, up to the bottom of the plane.

Fixed: a block with no title goes by the name of its own row in the contents everywhere the page names it: the conversation's item line, a thread's place, the comment box, Show in page, and the keep and check labels. Before, these used the block's type, so a prose block with no title was called "prose" and the contents showed a fold named "prose" over its one row. The name is the one each block already gave its row: a prose block's first words (now without its Markdown marks), a figure's caption or alt text, a question's first prompt, a finding's reference and summary, a code block's language, a chart's kind ("Bar chart"), and a story's or steps block's id.
