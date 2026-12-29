---
'@osdlc/parley': patch
---

Fixed: a wide diagram no longer shrinks until its words cannot be read. It shrinks a little to fit, and no further than where its smallest words are 9 px. Past that it scrolls sideways in its own box, and the Expand button stays at the box's right edge. The page itself does not scroll sideways. On a phone a drawing may now scroll where before it shrank. On a canvas a diagram still fits its card, and in print it fits the page.
