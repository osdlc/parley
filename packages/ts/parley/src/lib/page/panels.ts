/**
 * Where a side panel sits. Each panel (the contents, `nav`, and the conversation, `right`) has one
 * button in its head that opens a menu of three modes, kept per browser and per panel:
 *
 * - Pinned: beside the reading, which moves over. It stays as the reader left it, open or closed.
 * - Rail: a strip of icons and counts at its edge. A press on one opens the panel over the reading.
 * - Hover: hidden. Its button opens it over the reading, under the pointer or with the focus.
 *
 * Style is how a panel looks, and gives each its first mode: in Islands the contents start as Hover
 * and the conversation as Pinned; in Bars both are Pinned. A mode the reader picks holds in both
 * styles. A phone has no modes: a panel covers the reading, one at a time.
 */
import { ctl } from './icons.ts'

export type Panel = 'nav' | 'right'

const MODES = [
  ['pinned', 'Pinned', 'Beside the reading, which moves over'],
  ['rail', 'Rail', 'A strip of icons and counts; a press opens the panel'],
  ['hover', 'Hover', 'Hidden; its button opens it over the reading'],
] as const

/** The panel button and its menu, in a panel's head. */
export const panelBtn = (k: Panel): string =>
  `<div class="panel-at" data-panel="${k}"><button type="button" class="x-btn" data-panel-btn aria-haspopup="menu" aria-expanded="false" title="Where this panel sits">${ctl('panel', 'Panel')}</button><div class="panel-menu say" role="menu" aria-label="Where this panel sits" hidden>${MODES.map(([m, word, title]) => `<button type="button" role="menuitemradio" aria-checked="false" tabindex="-1" data-panel-mode="${m}" title="${title}">${ctl(m, word)}</button>`).join('')}</div></div>`

/** The two rails, one at each edge of the reading. The page's tallies fill the counts. */
export const RAILS_HTML = /* @__PURE__ */ (() => {
  const tab = (t: string, g: 'comment' | 'question' | 'chat', word: string) =>
    `<button type="button" data-rail-tab="${t}" title="${word}">${ctl(g, word)}<span class="tab-n" data-n="${t}"></span></button>`
  return `<div class="rail" data-rail="nav" role="group" aria-label="Contents rail"><button type="button" data-rail-tab title="Contents ([)">${ctl('contents', 'Contents')}<span class="nav-q" hidden></span><span class="nav-c" hidden></span></button></div><div class="rail" data-rail="right" role="group" aria-label="Conversation rail">${tab('threads', 'comment', 'Threads')}${tab('questions', 'question', 'Questions')}${tab('doc', 'chat', 'Agent chat')}</div>`
})()

export const PANELS_CSS = `\
/* Where a panel sits: its button and menu, and the rails. */
.panel-at { position: relative; flex: none; }
.nav-top .panel-at { margin-left: auto; }
.panel-menu { position: absolute; z-index: 5; top: calc(100% + 4px); right: 0; display: grid; padding: 4px; border-radius: 10px; background: var(--pane); box-shadow: var(--shadow), 0 0 0 1px var(--line); }
.panel-menu[hidden] { display: none; }
.panel-menu button { display: flex; align-items: center; gap: 8px; padding: 6px 14px 6px 8px; border: 0; border-radius: var(--radius-sm); background: none; color: var(--fg); font-size: 13px; cursor: pointer; }
.panel-menu button:is(:hover, :focus-visible) { background: var(--code-bg); }
.panel-menu [aria-checked="true"] { color: var(--accent); font-weight: 600; }
.rail { display: none; position: fixed; z-index: 8; top: calc(var(--clear) + 8px); left: 14px; flex-direction: column; gap: 2px; width: 40px; padding: 4px; border-radius: 20px; background: var(--pane); box-shadow: 0 0 0 1px var(--line); }
.rail[data-rail="right"] { left: auto; right: calc(var(--line-w) + 6px); }
:root[data-style="bars"] .rail { top: calc(var(--bar) + 8px); border-radius: 10px; }
.rail button { display: grid; justify-items: center; gap: 3px; min-height: 32px; padding: 8px 0; border: 0; border-radius: 16px; background: none; color: var(--fg); font-size: 11px; overflow-wrap: anywhere; cursor: pointer; }
:root[data-style="bars"] .rail button { border-radius: 7px; }
/* Icons whatever Buttons says: a word does not fit. Its title has it. */
.rail button > .ic { display: block !important; }
.rail button > .w.w { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.rail button:hover { background: var(--code-bg); }
body.nav-rail:not(.nav-open) [data-rail="nav"], body.right-rail:not(.right-open) [data-rail="right"] { display: flex; }
/* The reading keeps its words and its pins clear of a rail, and moves over for a pinned panel that is a card. */
body.nav-rail .left { padding-left: 88px; }
body.right-rail .left { padding-right: 88px; }
body.nav-rail .banners { padding-left: 68px; }
body.right-rail .banners { padding-right: 68px; }
/* Narrower than the card that opens over the page, so both panels leave the reading some room at 1100px. */
body.nav-aside { --nav-card: 15rem; --nav-room: calc(var(--nav-card) + 32px); }
body.nav-aside .nav-pane { bottom: 14px; max-height: none; }
body.nav-aside.nav-open .left { padding-left: var(--nav-room); }
body.nav-aside.nav-open .banners { padding-left: var(--nav-room); }
body.right-aside.right-open .left { padding-right: var(--conv-room); }
body.right-aside.right-open .banners { padding-right: calc(var(--conv-room) - 36px); }
/* The status island keeps to the middle of the reading. */
body.nav-aside.nav-open { --from-nav: calc(var(--nav-card) / 2 + 4px); }
body.right-aside.right-open { --from-conv: calc(var(--conv-w) / 2 + 11px); }
@media (max-width: 760px) { .panel-at { display: none; } }
@media print { .rail { display: none !important; } }
`

/**
 * What decides where a panel sits. The script before the first paint holds it as `parleySits`
 * (`PANES_BOOT_JS`), and the page's own script takes it from there. It uses `root`, and passes on `store` and
 * `stored`, what this browser keeps of the panes.
 *
 * - `picked`: the modes picked on this page, which hold where the browser stores nothing.
 * - `modeOf`: the mode the reader picked for a panel, else the style's own.
 * - `loose`: the panel closes by itself, like the fold-outs: Rail, Hover, and the contents where
 *   there is no room to pin them.
 * - `floats`: it is a card over the page, not a column of it.
 * - `aside`: a card the reading moves over for.
 * - `beside`: it sits beside the reading, as a column or as such a card.
 * - `startsOpen`: a pinned panel starts as the reader left it. At first a column is open (the
 *   conversation when the page has questions or findings) and a card is closed.
 */
export const SITS_JS = `\
  const narrowMq = matchMedia('(max-width: 1100px)'), phoneMq = matchMedia('(max-width: 760px)'), roomMq = matchMedia('(min-width: 1000px)');
  const bars = () => root.dataset.style === 'bars';
  const picked = {};
  const modeOf = (k) => { const m = phoneMq.matches ? '' : picked[k] || stored(k + ':mode'); return ['pinned', 'rail', 'hover'].includes(m) ? m : k === 'nav' && (phoneMq.matches || !bars()) ? 'hover' : 'pinned'; };
  const loose = (k) => modeOf(k) !== 'pinned' || (k === 'nav' && narrowMq.matches);
  const floats = (k) => !bars() || narrowMq.matches || loose(k);
  const aside = (k) => floats(k) && !loose(k) && (k === 'nav' || roomMq.matches);
  const beside = (k) => aside(k) || !floats(k);
  const startsOpen = (k) => { const s = stored(k); return !loose(k) && (s === '1' ? beside(k) : s === null && !floats(k) && (k === 'nav' || document.body.hasAttribute('data-details'))); };
  const sitClasses = (k) => { const c = document.body.classList; c.toggle(k + '-float', floats(k)); c.toggle(k + '-aside', aside(k)); c.toggle(k + '-rail', modeOf(k) === 'rail'); };
  return { store, stored, narrowMq, phoneMq, roomMq, picked, modeOf, loose, floats, aside, beside, startsOpen, sitClasses };`

/** The menu and the rails. `placePanes` (DOCKS_JS) puts a mode into effect. */
export const PANELS_JS = `\
  // ---- the panel button: its menu picks where the panel sits
  for (const at of $$('.panel-at')) {
    const k = at.dataset.panel, btn = $('[data-panel-btn]', at), menu = $('.panel-menu', at), items = $$('[data-panel-mode]', menu);
    const show = (on) => { menu.hidden = !on; btn.setAttribute('aria-expanded', String(on)); if (on) items.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.panelMode === modeOf(k)))); };
    btn.addEventListener('click', () => { show(menu.hidden); if (!menu.hidden) items.find((b) => b.getAttribute('aria-checked') === 'true').focus(); });
    at.addEventListener('focusout', (e) => { if (!at.contains(e.relatedTarget)) show(false); });
    at.addEventListener('keydown', (e) => {
      if (menu.hidden) return;
      if (e.key === 'Escape') { e.stopPropagation(); btn.focus(); show(false); return; }
      const step = { ArrowDown: 1, ArrowUp: items.length - 1 }[e.key]; if (step) { e.preventDefault(); items[(items.indexOf(document.activeElement) + step) % items.length].focus(); }
    });
    // Pinned opens the panel for good; the other two close it to its strip or its button.
    menu.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const m = b.dataset.panelMode; btn.focus(); show(false); picked[k] = m; store(k + ':mode', m); placePanes(); openPane(k, m === 'pinned', m === 'pinned'); renderIntro(); });
  }
  $$('[data-rail] button').forEach((b) => b.addEventListener('click', (e) => { const k = b.parentElement.dataset.rail; if (b.dataset.railTab) setTab(b.dataset.railTab, true); togglePane(k, !e.detail); }));

`
