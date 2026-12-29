/**
 * The chrome around the reading: the round contents button (the thumb), the status island, the
 * corner island with its settings fold-out, and the keys sheet. It comes in two styles, picked
 * under Style and kept per browser. Islands floats the three pieces over the reading. Bars sets
 * them in one top bar, and on a wide screen keeps the contents and the conversation open as
 * columns. The markup is the same in both: the stylesheet lays it out from the root's
 * `data-style`. Nothing here knows how the reading is laid out; `marks.ts` holds what does.
 */
import { CORNER_JS, FOLD_CLOSE } from './corner.ts'
import { ctl } from './icons.ts'
import { KEYS_HTML } from './palette.ts'
import { sheetHtml } from './sheet.ts'

/** The contents button: a ring that fills with the share of questions answered. */
export const THUMB_HTML = `<button type="button" class="thumb" id="thumb" data-toggle="nav" aria-controls="nav-pane" aria-expanded="false" title="Contents ([)"><svg class="thumb-ring" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18"/><circle class="thumb-fill" cx="20" cy="20" r="18" pathLength="100"/></svg>${ctl('contents', 'Contents')}</button>`

/**
 * The status island: a short count that folds out into the question meter, the open questions,
 * the save and listener state, and the actions (new replies, Send, Finish review). The mark beside
 * the count shows only when the page is not live: offline, static, or an outdated server (`drawHealth`).
 */
export function islandHtml(part: { meter: string; state: string; actions: string }): string {
  return `<section class="island" id="island" aria-label="Review status"><div class="island-head"><button type="button" class="island-bar" id="island-bar" aria-expanded="false" aria-controls="island-more" aria-describedby="persist listener"><span class="island-n" id="island-n"></span><span class="island-new" id="island-new"></span></button><button type="button" class="bar-btn" id="health" aria-haspopup="dialog" title="" hidden>${ctl('offline', 'Offline')}</button></div><div class="island-more" id="island-more" hidden><div class="slot" data-live="qbar">${part.meter}</div><p class="island-talk" id="island-talk"></p><ul class="island-open" id="island-open"></ul><div class="island-state">${part.state}</div><div class="island-acts say">${part.actions}${FOLD_CLOSE}</div></div></section>`
}

/** The conversation's button, in the corner island. */
export const TALK_HTML = /* @__PURE__ */ (() =>
  `<button type="button" class="corner-btn" id="talk" data-toggle="right" aria-controls="conv" aria-expanded="false" title="Conversation (])">${ctl('talk', 'Conversation')}<span class="corner-n" id="talk-n"></span><span class="sr-only" id="talk-new"></span></button>`)()

/** The button of the Settings dialog, last of the corner island's tools. */
export const SETTINGS_BTN_HTML = /* @__PURE__ */ (() =>
  `<button type="button" id="settings-btn" class="bar-btn" aria-haspopup="dialog" title="Settings, keys and export">${ctl('gear', 'Settings')}</button>`)()

/** The keys sheet `?` opens: the page's one list of keys, the same one Settings shows. */
export const KEYS_SHEET_HTML = /* @__PURE__ */ sheetHtml({
  id: 'keys',
  name: 'keys',
  title: 'Keyboard shortcuts',
  body: `${KEYS_HTML}<p>Buttons, in Settings, shows icons, words or both. The buttons that send, delete or give the verdict, and those beside them, always have their words.</p>`,
})

/** The thumb, the two islands and their fold-outs, in Islands and in Bars. */
export const CHROME_CSS = `\
/* The chrome in Islands: three pieces fixed over the reading. The bar and its two ends are only
   wrappers here; Bars, further down, makes them a real top bar. --clear is where the islands end, --bar how high the bar is;
   --conv-w is a floating conversation's width and --conv-room what it takes from the reading:
   lengths in a custom property keep their size at every density, as the pieces they make room for do. */
.bar { flex: none; height: 0; }
.bar-left, .bar-right { display: contents; }
.thumb { position: fixed; z-index: 12; top: 14px; left: 14px; flex: none; display: grid; place-items: center; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 50%; background: var(--pane); color: var(--fg); cursor: pointer; }
.thumb-ring { position: absolute; inset: 0; transform: rotate(-90deg); fill: none; stroke: var(--line-strong); stroke-width: 2.5; }
.thumb .thumb-fill { stroke: var(--fg); stroke-dasharray: var(--p, 0) 100; transition: stroke-dasharray .4s var(--ease); }
/* The title heads the open contents, beside the thumb; with the contents closed it is for a screen reader only. */
.top-title { position: fixed; z-index: 12; top: 14px; left: 64px; width: calc(min(var(--nav-card), 100vw - 16px) - 68px); height: 40px; display: flex; align-items: center; pointer-events: none; }
.top-title h1 { font-size: 14px; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
body:not(.nav-open) .top-title { width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.island { z-index: 10; left: calc(50% + var(--from-nav, 0px) - var(--from-conv, 0px)); transform: translateX(-50%); max-width: calc(100vw - 120px); transition: left .22s var(--ease); }
.island.open { z-index: 14; max-width: calc(100vw - 16px); }
.island-bar { display: flex; align-items: center; gap: 10px; max-width: 100%; height: 40px; margin: 0 auto; padding: 0 16px; overflow: hidden; border: 0; border-radius: 20px; background: transparent; color: inherit; font-size: 13px; white-space: nowrap; cursor: pointer; }
/* The mark of a page that is not live, beside the count. */
.island-head { display: flex; align-items: center; justify-content: center; min-width: 0; }
.island-head .island-bar { flex: 0 1 auto; min-width: 0; margin: 0; }
#health { margin-right: 6px; color: var(--warn-text); }
#health[data-state="static"] { color: var(--muted); }
/* Its words are redrawn as a field loses the focus to it; a press on a word would then be no click. */
.island-bar > * { pointer-events: none; }
.island-n { color: var(--muted); font-variant-numeric: tabular-nums; }
.island-n b { color: var(--fg); font-weight: 600; }
.island-new { color: var(--accent); font-weight: 600; }
.island-new:empty { display: none; }
.island-n:not(:empty) + .island-new::before { content: '· ' / ''; color: var(--muted); }
/* Answers not saved to the server: the bar says so while the island is closed. */
.island-bar::after { flex: none; font-size: 11px; font-weight: 600; }
body:not(.static) .island:has(#persist.local:not(.lost, .broken)) .island-bar::after { content: 'this browser only'; color: var(--warn-text); }
.island:has(#persist:is(.lost, .broken)) .island-bar::after { content: 'not saved'; color: var(--danger-text); }
.island-more { width: min(28.75rem, calc(100vw - 16px)); padding: 0 16px 14px; animation: fold-in .2s var(--ease); }
/* The meter: the segments on a row of their own, the tally and the legend's button under them. */
.island .qbar { flex-wrap: wrap; gap: 0 6px; margin: 2px 0 10px; padding: 3px 4px 1px 6px; border-radius: 12px; }
.island .qbar-track { flex: 1 1 100%; max-width: none; }
.island .qbar-tally { flex: 1; padding-left: 4px; font-size: 12px; }
.island-talk { margin: 0; font-size: 12px; color: var(--muted); }
.island-open { list-style: none; margin: 8px 0 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 2px; font-size: 13px; }
.island-open:empty { display: none; }
.island-open a { display: block; margin: 0 -8px; padding: 4px 8px; border-radius: 8px; color: var(--fg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.island-open a:hover { background: var(--code-bg); text-decoration: none; }
.island-open .more { padding: 2px 0; color: var(--muted); }
.island-state, .island-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
.island-state { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--line); font-size: 12px; color: var(--muted); }
.island-state .pill { flex: 0 1 auto; min-width: 0; font-size: 12px; white-space: normal; }
.island-acts { margin-top: 8px; gap: 6px; }
#talk { padding: 0 10px 0 9px; }
.corner-n { font-variant-numeric: tabular-nums; }
.corner-n:empty { display: none; }
#talk.unread::after { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
/* Bars: one top bar. The contents button and the title, the status, then the corner's buttons;
   each fold-out hangs under its button. */
:root[data-style="bars"] .bar { flex: none; position: relative; z-index: 13; display: flex; align-items: center; gap: 12px; height: var(--bar); padding: 0 12px 0 10px; border-bottom: 1px solid var(--line); background: var(--pane); }
:root[data-style="bars"] :is(.bar-left, .bar-right) { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: 10px; }
:root[data-style="bars"] .bar-right { justify-content: flex-end; }
:root[data-style="bars"] .thumb { position: relative; inset: auto; width: 32px; height: 32px; }
:root[data-style="bars"] .top-title { position: static; width: auto; height: auto; min-width: 0; overflow: visible; clip: auto; pointer-events: auto; }
:root[data-style="bars"] .top-title h1 { display: block; white-space: nowrap; text-overflow: ellipsis; }
:root[data-style="bars"] .island-bar { height: 32px; border-radius: 10px; }
:root[data-style="bars"] :is(.island-bar:hover, .island.open .island-bar) { background: var(--code-bg); }
:root[data-style="bars"] .island-more { left: 50%; translate: -50% 0; padding-top: 12px; }
@media (max-width: 760px) {
  .thumb { top: 10px; left: 10px; width: 36px; height: 36px; }
  .top-title { top: 8px; left: 54px; width: calc(100vw - 190px); }
  /* Centred in the room between the thumb and the corner island, which is the wider of the two. */
  .island { top: 10px; left: calc(50% - 32px); max-width: calc(100vw - 180px); }
  .island.open { left: 8px; right: 8px; transform: none; max-width: none; }
  .island-bar { height: 36px; gap: 8px; padding: 0 13px; }
  body:not(.static) .island:has(#persist.local:not(.lost, .broken)) .island-bar::after { content: 'local'; }
  .island-more { width: auto; }
  :root[data-style="bars"] .bar { gap: 6px; padding: 0 calc(var(--line-w) + 8px) 0 8px; }
  :root[data-style="bars"] :is(.bar-left, .bar-right) { flex: none; }
  :root[data-style="bars"] .top-title { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  :root[data-style="bars"] .island { flex: 1; min-width: 0; display: flex; justify-content: center; }
  :root[data-style="bars"] .island-more { position: fixed; top: calc(var(--bar) + 6px); left: 8px; right: 8px; translate: none; width: auto; }
}
.island-head:has(#health:not([hidden])) .island-bar { padding-right: 6px; }
@media (max-width: 599px) { .island-n .wide { display: none; } }
/* With words on, the contents button is a pill, and a phone's status moves to a row of its own. */
:root[data-buttons] .thumb { display: inline-flex; align-items: center; gap: 6px; width: auto; padding: 0 14px; border-radius: 20px; box-shadow: 0 0 0 1px var(--line); font-size: 13px; }
:root[data-buttons] .thumb-ring { display: none; }
:root[data-buttons] .top-title { left: 130px; width: calc(min(var(--nav-card), 100vw - 16px) - 134px); }
@media (max-width: 760px) {
  :root[data-buttons] { --clear: 88px; --bar: 96px; }
  :root[data-buttons] .island { top: 52px; left: 50%; max-width: calc(100vw - 16px); }
  :root[data-buttons] .island.open { left: 8px; }
  :root[data-buttons][data-style="bars"] .bar { flex-wrap: wrap; justify-content: space-between; align-content: center; }
  :root[data-buttons][data-style="bars"] .island { order: 1; flex: 1 0 100%; top: 0; left: 0; }
}
/* With icons and words on a phone under 400 px, the top buttons draw in and the conversation count sits on its icon, so they fit one row in a wide font and with any count. */
@media (max-width: 399px) {
  :root[data-buttons="both"] .thumb { gap: 5px; padding: 0 11px; }
  :root[data-buttons="both"] :is(.corner-btn, #talk) { padding: 0 6px; }
  :root[data-buttons="both"] #talk-n { position: absolute; top: -2px; right: calc(100% - 25px); min-width: 14px; height: 14px; padding: 0 3px; border-radius: 7px; background: var(--pane); box-shadow: 0 0 0 1px var(--line-strong); font-size: 9px; line-height: 14px; text-align: center; }
}
/* Under 360 px the conversation button keeps only its icon. Its word stays for screen readers. */
@media (max-width: 359px) {
  :root[data-buttons="both"] #talk > .w { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
}
@media (prefers-reduced-motion: reduce) { .island-more, .nav-pane, .conv { animation: none !important; } }

`

/** The fold-outs, the island's words, the corner's buttons and the keys sheet. */
export const CHROME_JS = /* @__PURE__ */ (() => `\
  // ---- the status island: a short count that folds out (foldOut, with the panes)
  const island = $('#island'), islandMore = $('#island-more'), islandBtn = $('#island-bar');
  const islandFold = foldOut([island], islandBtn, () => !islandMore.hidden, (on) => {
    islandMore.hidden = !on; island.classList.toggle('open', on); islandBtn.setAttribute('aria-expanded', String(on));
    if (on) seeCurrentSeg();
  });
  islandBtn.addEventListener('click', () => islandFold.toggle());
  // What goes from the island to the conversation or to a sheet closes the island behind it.
  island.addEventListener('click', (e) => { if (e.target.closest('[data-fold-close], [data-nav-question], [data-go-question], #unread, #unseen, #finish, #change-verdict, #export, #export-download')) islandFold.close(); });
  let islandLinks = '';
  /**
   * The island's count, the lines its fold-out opens with, and the thumb's ring. Earlier parts
   * call this (drawTree, renderUnread), but only once the page has loaded: it needs what is above.
   */
  function drawIsland() {
    const { total, done } = qCounts(), open = DATA.questions.filter((q) => !isAnswered(q.id)), verdict = verdictWord();
    const fresh = unreadReplies().length, replies = plural(fresh, 'new reply', 'new replies');
    const threads = answers.comments.filter((c) => (DATA.sectionOf[c.node] || c.node) !== DATA.doc).length;
    // A phone's bar has room for the count alone, or the verdict alone.
    $('#island-n').innerHTML = (total ? '<span class="n' + (verdict ? ' wide' : '') + '"><b>' + done + '</b>/' + total + '</span>' : verdict ? '' : 'Review') + (verdict ? (total ? '<span class="wide"> · </span>' : '') + '<b>' + verdict + '</b>' : total ? '<span class="wide"> answered</span>' : '');
    $('#island-new').textContent = fresh ? fresh + ' new' : '';
    islandBtn.setAttribute('aria-label', 'Review status: ' + (verdict ? verdict + ', ' : '') + (total ? done + ' of ' + total + ' questions answered' : 'no questions') + (fresh ? ', ' + replies : ''));
    $('#island-talk').textContent = plural(threads, 'thread') + (fresh ? ', ' + replies : '');
    const links = open.slice(0, 4).map((q) => '<li><a class="island-q" href="#q-' + esc(q.id) + '" data-go-question="' + esc(q.id) + '">' + esc(String(q.prompt).replace(/\\x60/g, '')) + '</a></li>').join('') + (open.length > 4 ? '<li class="more">' + (open.length - 4) + ' more</li>' : '');
    // This runs on every redraw. The links change only with the open questions, and the one with the focus keeps it.
    if (links !== islandLinks) {
      const list = $('#island-open'), at = list.contains(document.activeElement) && document.activeElement.dataset.goQuestion;
      list.innerHTML = islandLinks = links;
      if (at) ($('[data-go-question="' + CSS.escape(at) + '"]', list) || $('a', list) || islandBtn).focus({ preventScroll: true });
    }
    // The author comes with the document's data, which a rewrite replaces; this markup stays.
    const line = (DATA.author && DATA.author.line) || '', wrote = $('#written');
    wrote.hidden = !line; wrote.textContent = 'Written by ' + line; $('#about-written').textContent = line || 'The document does not say';
    $('#thumb').title = 'Contents' + (total ? ' · ' + done + ' of ' + total + ' answered' : '') + ' ([)';
    $('#thumb').style.setProperty('--p', String(total ? Math.round((100 * done) / total) : 100));
  }
${CORNER_JS}  // ---- ? shows the keys, and closes them
  const keysSheet = $('#keys');
  window.addEventListener('keydown', (e) => {
    if (e.key !== '?' || e.metaKey || e.ctrlKey || e.altKey || isTyping(e) || (keysSheet.hidden && overlayOpen())) return;
    e.preventDefault(); e.stopPropagation(); if (keysSheet.hidden) showSheet(keysSheet); else hideSheet(keysSheet);
  }, true);

`)()
