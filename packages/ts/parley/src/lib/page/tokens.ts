/** The colour and size tokens of both themes, shared by the review page and the index. */
export const THEME_CSS = `\
/* Tokens. Light first; the two dark blocks only redefine, and only on screen, so print is light.
   Neutral greys lean warm in light and cool in dark, like macOS. */
:root {
  --bg: #f5f5f7; --pane: #ffffff; --fg: #1d1d1f; --muted: #6e6e73; --line: rgba(0,0,0,.08); --line-strong: rgba(0,0,0,.14);
  --accent: #005ec8; --accent-soft: rgba(0,94,200,.10); --accent-fill: #005ec8; --warn: #b25d00; --warn-soft: rgba(255,159,10,.16);
  --danger: #c7282f; --danger-soft: rgba(255,59,48,.12); --code-bg: #f2f2f4; --hi: rgba(255,214,10,.38); --hi-strong: rgba(255,204,0,.62);
  --ok: #1f8a3b; --ok-soft: rgba(52,199,89,.16); --kw: #7c3aed; --badge: #1d1d1f; --glass: rgba(245,245,247,.78);
  /* Text in the colour of ok, warn and danger: darker than the chip colours, so it reaches 4.5:1
     in light mode on the page or on a -soft fill. --accent-fill is the fill under white text. */
  --ok-text: #166b2b; --warn-text: #8f4a00; --danger-text: #b3242a;
  /* Workflow lanes past the first four, as text on their own tint. */
  --lane-1: #7d32b8; --lane-4: #08698f; --lane-5: #b81a43;
  /* The selected item's fill: light enough that muted text and chips on it keep 4.5:1. */
  --sel-bg: color-mix(in srgb, var(--accent) 6%, var(--pane));
  --radius: 8px; --radius-sm: 6px;
  --mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  --sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;
  --shadow: 0 1px 2px rgba(0,0,0,.05), 0 8px 24px rgba(0,0,0,.08);
}
@media screen and (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {
  --bg: #1c1c1e; --pane: #242426; --fg: #f2f2f7; --muted: #98989f; --line: rgba(255,255,255,.09); --line-strong: rgba(255,255,255,.16);
  --accent: #6cb4ff; --accent-soft: rgba(64,156,255,.16); --accent-fill: #0a6cdf; --warn: #ffb340; --warn-soft: rgba(255,179,64,.16);
  --danger: #ff6961; --danger-soft: rgba(255,105,97,.16); --code-bg: #1a1a1c; --hi: rgba(255,214,10,.22); --hi-strong: rgba(255,214,10,.42);
  --ok: #30d158; --ok-soft: rgba(48,209,88,.18); --kw: #c4a4ff; --badge: #e5e5ea; --glass: rgba(28,28,30,.72); --shadow: 0 1px 2px rgba(0,0,0,.4), 0 12px 32px rgba(0,0,0,.45);
  --ok-text: #30d158; --warn-text: #ffb340; --danger-text: #ff8a84;
  --lane-1: #d4a8f7; --lane-4: #6fd2ff; --lane-5: #ff8aa5;
  color-scheme: dark;
} }
@media screen { :root[data-theme="dark"] {
  --bg: #1c1c1e; --pane: #242426; --fg: #f2f2f7; --muted: #98989f; --line: rgba(255,255,255,.09); --line-strong: rgba(255,255,255,.16);
  --accent: #6cb4ff; --accent-soft: rgba(64,156,255,.16); --accent-fill: #0a6cdf; --warn: #ffb340; --warn-soft: rgba(255,179,64,.16);
  --danger: #ff6961; --danger-soft: rgba(255,105,97,.16); --code-bg: #1a1a1c; --hi: rgba(255,214,10,.22); --hi-strong: rgba(255,214,10,.42);
  --ok: #30d158; --ok-soft: rgba(48,209,88,.18); --kw: #c4a4ff; --badge: #e5e5ea; --glass: rgba(28,28,30,.72); --shadow: 0 1px 2px rgba(0,0,0,.4), 0 12px 32px rgba(0,0,0,.45);
  --ok-text: #30d158; --warn-text: #ffb340; --danger-text: #ff8a84;
  --lane-1: #d4a8f7; --lane-4: #6fd2ff; --lane-5: #ff8aa5;
  color-scheme: dark;
} }
`
