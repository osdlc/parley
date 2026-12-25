/**
 * The chrome around the reading: the round contents button (the thumb), the status island, the
 * corner island with its settings fold-out, and the keys sheet. It comes in two styles, picked
 * under Style and kept per browser. Islands floats the three pieces over the reading. Bars sets
 * them in one top bar, and on a wide screen keeps the contents and the conversation open as
 * columns. The markup is the same in both: the stylesheet lays it out from the root's
 * `data-style`. Nothing here knows how the reading is laid out; `marks.ts` holds what does.
 */
import { ICON_GEAR, ICON_MOON, ICON_SEARCH, ICON_SLIDERS, ICON_SUN, ICON_TALK } from './icons.ts'
import { KEYS_HTML, PALETTE_BTN_HTML } from './palette.ts'
import { PREFS, prefGroup } from './preferences.ts'

/** The contents button: a ring that fills with the share of questions answered. */
export const THUMB_HTML = `<button type="button" class="thumb" id="thumb" data-toggle="nav" aria-controls="nav-pane" aria-expanded="false" title="Contents ([)"><svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18"/><circle class="thumb-fill" cx="20" cy="20" r="18" pathLength="100"/></svg><span class="thumb-lines" aria-hidden="true"></span><span class="sr-only">Contents</span></button>`

/**
 * The status island: a short count that folds out into the question meter, the open questions,
 * the save and listener state, and the actions (new replies, Send, Finish review).
 */
export function islandHtml(part: { meter: string; state: string; actions: string }): string {
  return `<section class="island" id="island" aria-label="Review status"><button type="button" class="island-bar" id="island-bar" aria-expanded="false" aria-controls="island-more" aria-describedby="persist listener"><span class="island-n" id="island-n"></span><span class="island-new" id="island-new"></span></button><div class="island-more" id="island-more" hidden><div class="slot" data-live="qbar">${part.meter}</div><p class="island-talk" id="island-talk"></p><ul class="island-open" id="island-open"></ul><div class="island-state">${part.state}</div><div class="island-acts">${part.actions}</div></div></section>`
}

/**
 * The corner island: the conversation button, the light and dark switch, and a fold-out with the
 * style, appearance, text size and density choices over the tools (search, name, share, Settings).
 * `tools` is the name and share buttons, which belong to other modules.
 */
export function cornerHtml(tools: string): string {
  const row = (p: (typeof PREFS)[number]) =>
    `<div class="corner-row"><span>${p.label}</span>${prefGroup(p)}</div>`
  return `<section class="corner-island" id="corner" aria-label="Conversation and settings"><div class="corner-bar"><button type="button" class="corner-btn" id="talk" data-toggle="right" aria-controls="conv" aria-expanded="false" title="Conversation (])">${ICON_TALK}<span class="sr-only">Conversation</span><span class="corner-n" id="talk-n"></span><span class="sr-only" id="talk-new"></span></button><button type="button" class="corner-btn" id="theme-flip"><span class="flip-light">${ICON_SUN}</span><span class="flip-dark" hidden>${ICON_MOON}</span></button><button type="button" class="corner-btn" id="corner-btn" aria-expanded="false" aria-controls="corner-more" title="Style, appearance and tools">${ICON_SLIDERS}<span class="sr-only">Style, appearance and tools</span></button></div><div class="corner-more" id="corner-more" hidden>${PREFS.map(row).join('')}<div class="corner-tools">${PALETTE_BTN_HTML(ICON_SEARCH)}${tools}<button type="button" id="settings-btn" class="bar-btn" aria-haspopup="dialog" title="Settings, keys and export">${ICON_GEAR}<span>Settings</span></button></div></div></section>`
}

/** The keys sheet `?` opens: the page's one list of keys, the same one Settings shows. */
export const KEYS_SHEET_HTML = `<div id="keys" class="sheet" hidden><div class="sheet-body" role="dialog" aria-modal="true" aria-labelledby="keys-title"><h3 id="keys-title">Keyboard shortcuts</h3>${KEYS_HTML}<div class="form-row"><button type="button" id="keys-close" class="quiet">Close</button></div></div></div>`

/** The thumb, the two islands and their fold-outs, in Islands and in Bars. */
export const CHROME_CSS = `\
/* The chrome in Islands: three pieces fixed over the reading. The bar and its two ends are only
   wrappers here; Bars, further down, makes them a real top bar. --clear is where the islands end
   --conv-w is a floating conversation's width and --conv-room what it takes from the reading:
   lengths in a custom property keep their size at every density, as the pieces they make room for do. */
:root { --ease: cubic-bezier(.2,.8,.2,1); --line-w: 28px; --clear: 54px; --conv-w: 400px; --conv-room: calc(var(--conv-w) + 78px); }
.bar { flex: none; height: 0; }
.bar-left, .bar-right { display: contents; }
.thumb { position: fixed; z-index: 12; top: 14px; left: 14px; flex: none; display: grid; place-items: center; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 50%; background: var(--pane); color: var(--fg); cursor: pointer; }
.thumb svg { position: absolute; inset: 0; transform: rotate(-90deg); fill: none; stroke: var(--line-strong); stroke-width: 2.5; }
.thumb .thumb-fill { stroke: var(--fg); stroke-dasharray: var(--p, 0) 100; transition: stroke-dasharray .4s var(--ease); }
.thumb-lines { width: 14px; height: 8px; border-block: 1.5px solid currentColor; }
/* The title heads the open contents, beside the thumb; with the contents closed it is for a screen reader only. */
.top-title { position: fixed; z-index: 12; top: 14px; left: 64px; width: calc(min(20rem, 100vw - 16px) - 68px); height: 40px; display: flex; align-items: center; pointer-events: none; }
.top-title h1 { font-size: 14px; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
body:not(.nav-open) .top-title { width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.island, .corner-island { position: fixed; top: 14px; border-radius: 20px; background: var(--glass); -webkit-backdrop-filter: blur(18px) saturate(1.4); backdrop-filter: blur(18px) saturate(1.4); box-shadow: 0 0 0 1px var(--line); }
.island.open, .corner-island.open { background: var(--pane); box-shadow: var(--shadow), 0 0 0 1px var(--line); }
.island { z-index: 10; left: 50%; transform: translateX(-50%); max-width: calc(100vw - 120px); transition: left .22s var(--ease); }
.island.open { z-index: 14; max-width: calc(100vw - 16px); }
.island-bar { display: flex; align-items: center; gap: 10px; max-width: 100%; height: 40px; margin: 0 auto; padding: 0 16px; overflow: hidden; border: 0; border-radius: 20px; background: transparent; color: inherit; font-size: 12.5px; white-space: nowrap; cursor: pointer; }
.island-n { color: var(--muted); font-variant-numeric: tabular-nums; }
.island-n b { color: var(--fg); font-weight: 600; }
.island-new { color: var(--accent); font-weight: 600; }
.island-new:empty { display: none; }
/* Answers not saved to the server: the bar says so while the island is closed. */
.island-bar::after { flex: none; font-size: 11px; font-weight: 600; }
body:not(.static) .island:has(#persist.local:not(.lost, .broken)) .island-bar::after { content: 'this browser only'; color: var(--warn-text); }
.island:has(#persist:is(.lost, .broken)) .island-bar::after { content: 'not saved'; color: var(--danger-text); }
.island-more { width: min(28.75rem, calc(100vw - 16px)); padding: 0 16px 14px; animation: fold-in .2s var(--ease); }
@keyframes fold-in { from { opacity: 0; transform: translateY(-6px); } }
/* The meter: the segments on a row of their own, the tally and the legend's button under them. */
.island .qbar { flex-wrap: wrap; gap: 0 6px; margin: 2px 0 10px; padding: 3px 4px 1px 6px; border-radius: 12px; }
.island .qbar-track { flex: 1 1 100%; max-width: none; }
.island .qbar-tally { flex: 1; padding-left: 4px; font-size: 12px; }
.island-talk { margin: 0; font-size: 12px; color: var(--muted); }
.island-open { list-style: none; margin: 8px 0 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 2px; font-size: 12.5px; }
.island-open:empty { display: none; }
.island-open a { display: block; margin: 0 -8px; padding: 4px 8px; border-radius: 8px; color: var(--fg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.island-open a:hover { background: var(--code-bg); text-decoration: none; }
.island-open .more { padding: 2px 0; color: var(--muted); }
.island-state, .island-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
.island-state { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--line); font-size: 11.5px; color: var(--muted); }
.island-state .pill { flex: 0 1 auto; min-width: 0; font-size: 11.5px; white-space: normal; }
.island-acts { margin-top: 8px; gap: 6px; }
.island-acts button.quiet, .island-acts #finish { padding: 4px 10px; font-size: 12px; border-radius: 999px; white-space: nowrap; }
.corner-island { z-index: 13; right: calc(var(--line-w) + 6px); display: flex; flex-direction: column; align-items: flex-end; max-width: calc(100vw - 16px); }
.corner-bar { flex: none; display: flex; align-items: center; gap: 2px; height: 40px; padding: 0 5px; }
.corner-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-width: 30px; height: 30px; padding: 0 7px; border: 0; border-radius: 15px; background: transparent; color: var(--fg); font: 600 12px var(--sans); cursor: pointer; }
.corner-btn > span:not(.sr-only) { display: inline-flex; }
.corner-btn:hover { background: var(--code-bg); }
.corner-btn[aria-expanded="true"] { background: var(--accent-soft); color: var(--accent); }
#talk { padding: 0 10px 0 9px; }
.corner-n { font-variant-numeric: tabular-nums; }
.corner-n:empty { display: none; }
#talk.unread::after { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
.corner-more { width: min(20rem, calc(100vw - 16px)); animation: fold-in .2s var(--ease); }
.corner-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 4px 12px 4px 16px; font-size: 12.5px; color: var(--muted); white-space: nowrap; }
.corner-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 8px; padding: 6px 10px; border-top: 1px solid var(--line); }
.corner-tools #settings-btn { margin-left: auto; }
.corner-tools kbd { display: none; }
/* Bars: one top bar. The contents button and the title, the status, then the corner's buttons;
   each fold-out hangs under its button. */
:root[data-style="bars"] .bar { flex: none; position: relative; z-index: 13; display: flex; align-items: center; gap: 12px; height: 48px; padding: 0 12px 0 10px; border-bottom: 1px solid var(--line); background: var(--pane); }
:root[data-style="bars"] :is(.bar-left, .bar-right) { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: 10px; }
:root[data-style="bars"] .bar-right { justify-content: flex-end; }
:root[data-style="bars"] .thumb { position: relative; inset: auto; width: 32px; height: 32px; }
:root[data-style="bars"] .top-title { position: static; width: auto; height: auto; min-width: 0; overflow: visible; clip: auto; pointer-events: auto; }
:root[data-style="bars"] .top-title h1 { display: block; white-space: nowrap; text-overflow: ellipsis; }
:root[data-style="bars"] :is(.island, .corner-island) { position: relative; inset: auto; transform: none; max-width: none; border-radius: 10px; background: none; -webkit-backdrop-filter: none; backdrop-filter: none; box-shadow: none; }
:root[data-style="bars"] .island-bar { height: 32px; border-radius: 10px; }
:root[data-style="bars"] :is(.island-bar:hover, .island.open .island-bar) { background: var(--code-bg); }
:root[data-style="bars"] .corner-bar { height: 36px; padding: 0; }
:root[data-style="bars"] :is(.island-more, .corner-more) { position: absolute; top: calc(100% + 8px); border-radius: 14px; background: var(--pane); box-shadow: var(--shadow), 0 0 0 1px var(--line); }
:root[data-style="bars"] .island-more { left: 50%; translate: -50% 0; padding-top: 12px; }
:root[data-style="bars"] .corner-more { right: 0; padding-top: 6px; }
@media (max-width: 760px) {
  :root { --line-w: 20px; --clear: 46px; }
  .thumb { top: 10px; left: 10px; width: 36px; height: 36px; }
  .top-title { top: 8px; left: 54px; width: calc(100vw - 80px); }
  /* Centred in the room between the thumb and the corner island, which is the wider of the two. */
  .island { top: 10px; left: calc(50% - 32px); max-width: calc(100vw - 180px); }
  .island.open { left: 8px; right: 8px; transform: none; max-width: none; }
  .island-bar { height: 36px; gap: 8px; padding: 0 13px; }
  body:not(.static) .island:has(#persist.local:not(.lost, .broken)) .island-bar::after { content: 'local'; }
  .island-more { width: auto; }
  .corner-island { top: 10px; border-radius: 18px; }
  .corner-island.open { right: 8px; }
  .corner-bar { height: 36px; padding: 0 3px; }
  /* The light and dark switch is in the fold-out's Appearance row here. */
  #theme-flip { display: none; }
  :root[data-style="bars"] .bar { height: 52px; gap: 6px; padding: 0 calc(var(--line-w) + 8px) 0 8px; }
  :root[data-style="bars"] :is(.bar-left, .bar-right) { flex: none; }
  :root[data-style="bars"] .top-title { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  :root[data-style="bars"] .island { flex: 1; min-width: 0; display: flex; justify-content: center; }
  :root[data-style="bars"] .island-more { position: fixed; top: 58px; left: 8px; right: 8px; translate: none; width: auto; }
  :root[data-style="bars"] .corner-more { position: fixed; top: 58px; right: 8px; }
}
@media (prefers-reduced-motion: reduce) { .island-more, .corner-more, .nav-pane, .conv { animation: none !important; } }

`

/** The fold-outs, the island's words, the corner's buttons and the keys sheet. */
export const CHROME_JS = `\
  // ---- the status island: a short count that folds out (foldOut, with the panes)
  const island = $('#island'), islandMore = $('#island-more'), islandBtn = $('#island-bar');
  const islandFold = foldOut([island], islandBtn, () => !islandMore.hidden, (on) => {
    islandMore.hidden = !on; island.classList.toggle('open', on); islandBtn.setAttribute('aria-expanded', String(on));
    if (on) seeCurrentSeg();
  });
  islandBtn.addEventListener('click', () => islandFold.toggle());
  // What goes from the island to the conversation or to a sheet closes the island behind it.
  island.addEventListener('click', (e) => { if (e.target.closest('[data-nav-question], [data-go-question], #unread, #unseen, #finish, #change-verdict, #export, #export-download')) islandFold.close(); });
  let islandLinks = '';
  /**
   * The island's count, the lines its fold-out opens with, and the thumb's ring. Earlier parts
   * call this (drawTree, renderUnread), but only once the page has loaded: it needs what is above.
   */
  function drawIsland() {
    const total = DATA.questions.length, open = DATA.questions.filter((q) => !isAnswered(q.id)), done = total - open.length;
    const fresh = unreadReplies().length, replies = fresh + (fresh === 1 ? ' new reply' : ' new replies');
    const threads = answers.comments.filter((c) => (DATA.sectionOf[c.node] || c.node) !== DATA.doc).length;
    $('#island-n').innerHTML = total ? '<b>' + done + '</b>/' + total : 'Review';
    $('#island-new').textContent = fresh ? fresh + ' new' : '';
    islandBtn.setAttribute('aria-label', 'Review status: ' + (total ? done + ' of ' + total + ' questions answered' : 'no questions') + (fresh ? ', ' + replies : ''));
    $('#island-talk').textContent = threads + (threads === 1 ? ' thread' : ' threads') + (fresh ? ', ' + replies : '');
    const links = open.slice(0, 4).map((q) => '<li><a class="island-q" href="#q-' + esc(q.id) + '" data-go-question="' + esc(q.id) + '">' + esc(String(q.prompt).replace(/\\x60/g, '')) + '</a></li>').join('') + (open.length > 4 ? '<li class="more">' + (open.length - 4) + ' more</li>' : '');
    // This runs on every redraw. The links change only with the open questions, and the one with the focus keeps it.
    if (links !== islandLinks) {
      const list = $('#island-open'), at = list.contains(document.activeElement) && document.activeElement.dataset.goQuestion;
      list.innerHTML = islandLinks = links;
      if (at) ($('[data-go-question="' + CSS.escape(at) + '"]', list) || $('a', list) || islandBtn).focus({ preventScroll: true });
    }
    $('#thumb').style.setProperty('--p', String(total ? Math.round((100 * done) / total) : 100));
  }
  // ---- the corner island: the conversation button, the light and dark switch, and the fold-out
  const corner = $('#corner'), cornerMore = $('#corner-more'), cornerBtn = $('#corner-btn');
  const cornerFold = foldOut([cornerBtn, cornerMore], cornerBtn, () => !cornerMore.hidden, (on) => {
    cornerMore.hidden = !on; corner.classList.toggle('open', on); cornerBtn.setAttribute('aria-expanded', String(on));
  });
  cornerBtn.addEventListener('click', () => cornerFold.toggle());
  // Each tool opens a sheet of its own.
  $('.corner-tools').addEventListener('click', (e) => { if (e.target.closest('button')) cornerFold.close(); });
  const darkMq = matchMedia('(prefers-color-scheme: dark)');
  const isDark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : darkMq.matches);
  /** The switch shows the theme the page is in and names the one a press gives. */
  function drawFlip() {
    const b = $('#theme-flip'), dark = isDark(), say = dark ? 'Switch to light' : 'Switch to dark';
    $('.flip-dark', b).hidden = !dark; $('.flip-light', b).hidden = dark;
    b.title = say; b.setAttribute('aria-label', say);
  }
  $('#theme-flip').addEventListener('click', () => prefs.theme(isDark() ? 'light' : 'dark'));
  darkMq.addEventListener('change', drawFlip);
  // ---- ? shows the keys: a sheet, so the page's single keys wait while it is open
  const keysSheet = $('#keys');
  function setKeys(on) { if (on) { showSheet(keysSheet); $('#keys-close').focus(); } else hideSheet(keysSheet); }
  $('#keys-close').addEventListener('click', () => setKeys(false));
  keysSheet.addEventListener('click', (e) => { if (e.target === keysSheet) setKeys(false); });
  window.addEventListener('keydown', (e) => {
    if (!keysSheet.hidden) {
      // Its one control keeps the focus; any other key but Enter and Space stays in the sheet.
      if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); e.stopPropagation(); setKeys(false); }
      else if (e.key === 'Tab') { e.preventDefault(); $('#keys-close').focus(); }
      else if (e.key !== 'Enter' && e.key !== ' ') e.stopPropagation();
      return;
    }
    if (e.key !== '?' || e.metaKey || e.ctrlKey || e.altKey || e.target.matches('textarea, input, select') || overlayOpen()) return;
    e.preventDefault(); e.stopPropagation(); setKeys(true);
  }, true);

`
