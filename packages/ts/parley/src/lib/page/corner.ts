/**
 * What a review page and the server's index share: the tokens, the controls, and the corner island
 * with the settings that fold out of it. The index takes the stylesheet's start (`SHARED_CSS`) and
 * runs the same script parts, so a setting has one form and one effect on both.
 */
import { BUTTONS_CSS, closeBtn, ctl, ICONS_CSS } from './icons.ts'
import { type Pref, PREFS, prefGroup } from './preferences.ts'
import { THEME_CSS } from './tokens.ts'

/** A fold-out's close, for a finger: a mouse leaves the fold-out, and Esc closes it. */
export const FOLD_CLOSE = closeBtn('data-fold-close')

/**
 * The corner island: a fold-out with the style, buttons, appearance, text size and density choices,
 * and a review page's own `rows` after them (its Layout) and `foot` under its tools (the version).
 * A review page puts its conversation button (`TALK_HTML`) before the fold-out's button and its
 * tools (search, name, share, Settings) under the choices.
 */
export function cornerHtml(page?: {
  talk: string
  tools: string
  rows?: Pref[]
  foot?: string
}): string {
  const row = (p: Pref) => `<div class="corner-row"><span>${p.label}</span>${prefGroup(p)}</div>`
  return `<section class="corner-island" id="corner" aria-label="${page ? 'Conversation and settings' : 'Settings'}"><div class="corner-bar">${page?.talk ?? ''}<button type="button" class="corner-btn" id="corner-btn" aria-expanded="false" aria-controls="corner-more" title="${page ? 'Style, appearance and tools' : 'Style and appearance'}">${ctl('sliders', 'View')}</button></div><div class="corner-more" id="corner-more" hidden>${[...PREFS, ...(page?.rows ?? [])].map(row).join('')}<div class="corner-tools">${page?.tools ?? ''}${FOLD_CLOSE}</div>${page?.foot ?? ''}</div></section>`
}

/** The button kinds, a row of choices, and the corner island in Islands and in Bars. */
const CORNER_CSS = `\
/* Controls. Primary is filled, one to a surface; quiet has an edge; bare (.bar-btn, .show-in, .x-btn) has
   none, for heads and toolbars. 28px high, 32px in a foot. A pill is for the bar and for filters. */
button.quiet, button.primary, .bar-btn, .show-in, .x-btn { flex: none; display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-width: 28px; height: 28px; padding: 0 10px; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--pane); cursor: pointer; font-size: 13px; white-space: nowrap; }
select.quiet { padding: 5px 10px; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--pane); cursor: pointer; font-size: 13px; }
button.primary { background: var(--accent-fill); color: #fff; border-color: transparent; font-weight: 600; }
.bar-btn, .show-in, .x-btn { padding: 0 7px; border-color: transparent; background: none; color: var(--muted); font-size: 12px; }
:is(button.quiet, .bar-btn, .show-in, .x-btn):hover, .bar-btn[aria-expanded="true"] { background: var(--code-bg); }
:is(.bar-btn, .x-btn):hover, .bar-btn[aria-expanded="true"] { color: var(--fg); }
:is(.form-row, .q-foot, .q-finish, .chat-form) > button { min-width: 32px; height: 32px; }
/* An icon alone is round. */
:root:not([data-buttons]) :is(button.quiet, button.primary, .bar-btn, .show-in, .x-btn):has(> .ic + .w:last-child:not(.say *)) { padding: 0; border-radius: 50%; aspect-ratio: 1; }
.segmented { display: inline-flex; padding: 2px; border-radius: 8px; background: var(--code-bg); border: 1px solid var(--line); }
.segmented button { padding: 3px 10px; border: 0; border-radius: 6px; background: transparent; color: var(--muted); font-size: 12px; cursor: pointer; }
.segmented button[aria-checked="true"] { background: var(--pane); color: var(--fg); box-shadow: 0 1px 2px rgba(0,0,0,.12); }
:root { --ease: cubic-bezier(.2,.8,.2,1); --line-w: 28px; --clear: 54px; --bar: 48px; --conv-w: 400px; --conv-room: calc(var(--conv-w) + 78px); --nav-card: 20rem; }
.island, .corner-island { position: fixed; top: 14px; border-radius: 20px; background: var(--glass); -webkit-backdrop-filter: blur(18px) saturate(1.4); backdrop-filter: blur(18px) saturate(1.4); box-shadow: 0 0 0 1px var(--line); }
.island.open, .corner-island.open { background: var(--pane); box-shadow: var(--shadow), 0 0 0 1px var(--line); }
@keyframes fold-in { from { opacity: 0; transform: translateY(-6px); } }
.corner-island { z-index: 13; right: calc(var(--line-w) + 6px); display: flex; flex-direction: column; align-items: flex-end; max-width: calc(100vw - 16px); }
.corner-bar { flex: none; display: flex; align-items: center; gap: 2px; height: 40px; padding: 0 5px; }
.corner-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-width: 30px; height: 30px; padding: 0 7px; white-space: nowrap; border: 0; border-radius: 15px; background: transparent; color: var(--fg); font: 600 12px var(--sans); cursor: pointer; }
.corner-btn:hover { background: var(--code-bg); }
.corner-btn[aria-expanded="true"] { background: var(--accent-soft); color: var(--accent); }
.corner-more { width: min(20rem, calc(100vw - 16px)); animation: fold-in .2s var(--ease); }
.corner-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 4px 12px 4px 16px; font-size: 13px; color: var(--muted); white-space: nowrap; }
.corner-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 8px; padding: 6px 10px; border-top: 1px solid var(--line); }
.corner-tools #settings-btn { margin-left: auto; }
[data-fold-close] { display: none; }
@media (hover: none) { [data-fold-close] { display: inline-flex; } }
.corner-tools kbd { display: none; }
:root[data-style="bars"] :is(.island, .corner-island) { position: relative; inset: auto; transform: none; max-width: none; border-radius: 10px; background: none; -webkit-backdrop-filter: none; backdrop-filter: none; box-shadow: none; }
:root[data-style="bars"] .corner-bar { height: 36px; padding: 0; }
:root[data-style="bars"] :is(.island-more, .corner-more) { position: absolute; top: calc(100% + 8px); border-radius: 14px; background: var(--pane); box-shadow: var(--shadow), 0 0 0 1px var(--line); }
:root[data-style="bars"] .corner-more { right: 0; padding-top: 6px; }
@media (max-width: 760px) {
  :root { --line-w: 20px; --clear: 46px; --bar: 52px; }
  .corner-island { top: 10px; border-radius: 18px; }
  .corner-island.open { right: 8px; }
  .corner-bar { height: 36px; padding: 0 3px; }
  :root[data-style="bars"] .corner-more { position: fixed; top: calc(var(--bar) + 6px); right: 8px; }
}
@media (prefers-reduced-motion: reduce) { .corner-more { animation: none !important; } }

`

/** The start of the page's stylesheet, and of the index's. */
export const SHARED_CSS = /* @__PURE__ */ (() => THEME_CSS + ICONS_CSS + BUTTONS_CSS + CORNER_CSS)()

/** `foldOut`, and what closes one. It uses `body`, `$`, `overlayOpen` and `isTyping`. */
export const FOLD_JS = `\
  // ---- fold-outs: the floating contents, the status island and the corner's settings. With a
  // mouse one opens when the pointer rests on it and closes when the pointer leaves. A press on its
  // button holds it open until Esc, a second press, a press elsewhere or the focus moving elsewhere.
  // One is open at a time. A pointer that has not moved opens nothing: a sheet closed over the button.
  // zones: what the pointer may rest on. btn: takes the focus back. can: whether hover opens it now.
  const folds = [];
  let mouseAt = '';
  addEventListener('pointermove', (e) => { mouseAt = e.clientX + ' ' + e.clientY; }, true);
  // byFocus: the keyboard's focus on the button opens it too.
  function foldOut(zones, btn, shown, show, can, byFocus) {
    let t = 0, held = false;
    const has = (el) => zones.some((z) => z.contains(el));
    // The button does not count: it keeps the focus after a press, and that must not hold a fold-out hover opened.
    const inside = () => document.activeElement !== btn && has(document.activeElement);
    // The pointer passing over a button does not close the panel someone is typing in.
    const typing = () => folds.some((f) => f !== me && f.shown() && document.activeElement.matches('textarea, input') && f.has(document.activeElement));
    const set = (on) => {
      if (on) folds.forEach((f) => { if (f !== me) f.close(); });
      const back = !on && inside(); show(on);
      // A pane has given the focus back itself.
      const a = document.activeElement; if (back && (a === body || has(a))) btn.focus({ preventScroll: true });
    };
    const me = {
      has, shown, btn,
      toggle() { clearTimeout(t); held = shown() ? !held : true; set(held); },
      close() { clearTimeout(t); held = false; if (shown()) set(false); },
    };
    const mouse = (e) => e.pointerType === 'mouse' && (!can || can());
    for (const z of zones) {
      z.addEventListener('pointerenter', (e) => { if (!mouse(e)) return; clearTimeout(t); if (!shown() && mouseAt !== e.clientX + ' ' + e.clientY) { held = false; t = setTimeout(() => { if (!typing()) set(true); }, 70); } });
      z.addEventListener('pointerleave', (e) => { if (!mouse(e)) return; clearTimeout(t); if (!held) t = setTimeout(() => { if (!held && shown() && !inside()) set(false); }, 260); });
      z.addEventListener('focusout', (e) => { if (e.relatedTarget && !has(e.relatedTarget) && shown()) me.close(); });
    }
    // Not when the focus comes back to it from what it opened.
    if (byFocus) btn.addEventListener('focus', (e) => { if (can() && !shown() && btn.matches(':focus-visible') && e.relatedTarget && !has(e.relatedTarget)) { held = false; set(true); } });
    folds.push(me); return me;
  }
  document.addEventListener('pointerdown', (e) => folds.forEach((f) => { if (!f.has(e.target)) f.close(); }));
  // Esc closes an open fold-out first, unless it is typed in a field outside it.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || overlayOpen()) return;
    const open = folds.filter((f) => f.shown());
    if (!open.length || $('#qbar-legend:not([hidden])') || (isTyping(e) && !open.some((f) => f.has(e.target)))) return;
    e.stopImmediatePropagation(); open.forEach((f) => f.close());
  });
`

/** The corner island's fold-out, after `FOLD_JS`. */
export const CORNER_JS = `\
  // ---- the corner island: the conversation button and the fold-out
  const corner = $('#corner'), cornerMore = $('#corner-more'), cornerBtn = $('#corner-btn');
  const cornerFold = foldOut([cornerBtn, cornerMore], cornerBtn, () => !cornerMore.hidden, (on) => {
    cornerMore.hidden = !on; corner.classList.toggle('open', on); cornerBtn.setAttribute('aria-expanded', String(on));
  });
  cornerBtn.addEventListener('click', () => cornerFold.toggle());
  // Each tool opens a sheet of its own.
  $('.corner-tools').addEventListener('click', (e) => { if (e.target.closest('button')) cornerFold.close(); });
`
