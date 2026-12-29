/** Comments: the Threads sections, the one comment box, and comment threads and replies. */
import { escapeHtml } from '../doc.ts'
import { ctl, icon, showBtn } from './icons.ts'

/**
 * One Threads section: the item's title, its thread list and links to the questions about it.
 * The item's detail is in the reading. `lead` goes before the threads (the whole document's note).
 */
export function sectionHtml(
  id: string,
  { cls = '', heading = '', lead = '', questions = '' } = {},
): string {
  const i = escapeHtml(id)
  return `<section class="node ${cls}" data-node="${i}" id="node-${i}">
      ${heading ? `<h3 class="node-title">${heading}</h3>` : ''}${lead}
      <div class="comments" data-comments="${i}"><ul class="comment-list"></ul></div>
      ${questions ? `<div class="node-questions">${questions}</div>` : ''}
    </section>`
}

/**
 * The one form that starts a thread: on an item, on selected words or on a region. It sits at the
 * top of the Threads tab, or in the file viewer's side while a file is open, and never inside a live
 * region, so a rewrite keeps it.
 */
export const COMPOSER_HTML = `<form class="comment-form" id="composer" hidden><div class="composer-head"><p class="composer-on" id="composer-label">New thread on <b id="composer-on"></b></p>${showBtn('c:', ' id="composer-show"')}</div><p class="composer-quote" id="composer-quote" hidden></p><p class="composer-note" id="composer-note" role="status" hidden></p><textarea rows="3" placeholder="Comment for the agent…" aria-labelledby="composer-label composer-quote"></textarea><div class="form-row say"><button type="button" class="quiet cancel" title="Cancel (Esc)">${ctl('close', 'Cancel')}</button><button type="submit" class="quiet" value="draft" title="Keep it to yourself for now; Send it later">${ctl('pencil', 'Save draft')}</button><button type="submit" class="primary" value="send" title="Send to agent">${icon('send')}<span class="w"><span class="if-served">Send to agent</span><span class="if-static">Add comment</span></span></button></div></form>`

/** The message box under the whole document's conversation, outside the live region so a rewrite keeps it. */
export const CHAT_HTML = `<form class="chat-form say" id="chat"><textarea rows="1" placeholder="Message the agent…" aria-label="Message the agent about the whole document"></textarea><button type="submit" class="primary" title="Enter sends; Shift+Enter breaks a line">${icon('send')}<span class="w"><span class="if-served">Send</span><span class="if-static">Add</span></span></button></form>`

/** Threads sections. */
export const DETAILS_CSS = `\
/* Threads sections: the selected item first, then every other item with threads */
#right { display: flex; flex-direction: column; gap: 12px; }
.node { order: 1; position: relative; scroll-margin-top: 8px; }
.node:not(.on):not(.has) { display: none; }
.node.on { order: -1; }
.node:not(.on) > .node-questions { display: none; }
.node-title { font-size: 12px; font-weight: 500; color: var(--muted); margin: 0 0 6px; cursor: pointer; }
#right > .elsewhere { order: 0; margin: 8px 0 0; }
#right > .empty { order: 2; margin: 4px 0; font-size: 13px; }
#docpane .node { display: block; }
#docpane .node h2 { margin-bottom: 4px; }
#docpane .thread.chat { padding: 0; border: 0; background: none; box-shadow: none; }
.chat-form { display: grid; grid-template-columns: 1fr auto; gap: 8px; align-items: end; margin: 0 -14px; padding: 10px 14px; border-top: 1px solid var(--line); background: var(--pane); }
.chat-form textarea { min-height: 34px; max-height: 40vh; padding: 7px 12px; border-radius: 17px; resize: none; line-height: 18px; }
.diff { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.diff h3.sub { margin-bottom: 4px; }
.warn { background: var(--warn-soft); color: inherit; padding: 6px 10px 6px 28px; border-radius: var(--radius-sm); margin: 8px 0; font-size: 13px; position: relative; }
.warn::before { content: '!'; position: absolute; left: 9px; top: 6px; width: 14px; height: 14px; border-radius: 50%; background: var(--warn); color: #fff; font: 700 11px/14px var(--sans); text-align: center; }
`

/** Threads, messages, reply forms and the comment box. */
export const THREAD_CSS = `\
.node.on .comments { margin-top: 10px; }
.node .comments:not(.has) .comment-list { display: none; }
.comment-list { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.thread { position: relative; padding: 10px 12px; border-radius: 10px; background: var(--pane); border: 1px solid var(--line-strong); box-shadow: 0 1px 2px rgba(0,0,0,.04); font-size: 13px; }
.msg { position: relative; display: grid; grid-template-columns: 22px minmax(0, 1fr); column-gap: 10px; align-items: start; }
/* The body may shrink below its widest word, code or table, so they wrap or scroll inside it. */
.msg-body { min-width: 0; }
.msg + .msg, .thread .reply-form { margin-top: 10px; }
.msg:has(+ .msg)::before, .msg:has(+ .reply-form)::before { content: ''; position: absolute; left: 10px; top: 25px; bottom: -11px; width: 2px; border-radius: 1px; background: var(--line-strong); }
.avatar { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 50%; background: var(--accent-fill); color: #fff; font: 600 11px/1 var(--sans); flex: none; }
.avatar.agent { background: var(--fg); color: var(--pane); cursor: help; }
.avatar svg { display: block; width: 12px; height: 12px; }
.msg .meta { display: flex; align-items: center; gap: 8px; min-height: 22px; font-size: 12px; color: var(--muted); }
.msg .meta .not-author { flex: none; padding: 0 7px; line-height: 18px; border: 1px solid var(--line-strong); border-radius: 999px; font-size: 11px; }
.msg .meta .who { min-width: 0; overflow-wrap: anywhere; font-weight: 600; color: var(--fg); font-size: 13px; }
.msg .meta .for { margin-left: auto; font-size: 11px; }
.msg .meta .state, .msg .action { font-size: 11px; font-weight: 600; letter-spacing: .02em; padding: 0 7px; line-height: 18px; border-radius: 999px; background: var(--warn-soft); color: var(--warn-text); white-space: nowrap; }
.msg .meta .state.draft { background: var(--code-bg); color: var(--muted); }
.msg .action { background: var(--ok-soft); color: var(--ok-text); }
.msg .action.changed { background: var(--accent-soft); color: var(--accent); }
.msg .action.declined { background: var(--danger-soft); color: var(--danger-text); }
.msg .text { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; color: var(--fg); }
.msg .text p { margin: 0; }
.msg .text > * + * { margin-top: 6px; }
.msg .text ul { margin: 0; padding-left: 18px; white-space: normal; }
.msg .text .tbl { white-space: normal; overflow-wrap: normal; }
.msg .quote { display: block; font: 12px var(--mono); color: var(--fg); background: var(--hi); padding: 2px 8px; border-radius: 4px; margin: 2px 0 6px; white-space: pre-wrap; overflow-wrap: anywhere; }
.msg .quote.orphan { background: var(--code-bg); color: var(--muted); text-decoration: line-through; }
.thread .foot { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
.thread .foot .delete { margin-right: auto; border-color: transparent; background: none; color: var(--muted); }
.thread .foot .delete:hover { color: var(--danger-text); }
.reply-form { display: grid; grid-template-columns: 22px 1fr auto; column-gap: 10px; align-items: center; }
.reply-form textarea { min-height: 30px; padding: 5px 11px; border-radius: 15px; resize: none; line-height: 18px; font-size: 13px; overflow: hidden; }
.reply-form.has-extra { grid-template-columns: 22px 1fr auto auto; column-gap: 8px; }
.reply-form .ack[aria-pressed="true"] { background: var(--ok-soft); color: var(--ok-text); border-color: transparent; }
.question .q-thread { margin-top: 10px; padding: 10px 12px; border: 1px solid var(--line-strong); border-radius: 10px; background: var(--pane); font-size: 13px; }
body.over-quote { cursor: pointer; }
.msg.pending { display: block; padding-left: 32px; font-size: 12px; color: var(--muted); }
/* A thread waiting on the agent: dots while an agent listens, a warning while none does (body[data-agent]). */
.pending-dots { display: none; margin-left: 6px; vertical-align: 1px; }
.pending-dots i { display: inline-block; width: 5px; height: 5px; margin: 0 1.5px; border-radius: 50%; background: var(--accent); animation: pending-pulse 1.2s ease-in-out infinite; }
.pending-dots i:nth-child(2) { animation-delay: .2s; }
.pending-dots i:nth-child(3) { animation-delay: .4s; }
@keyframes pending-pulse { 0%, 80%, 100% { opacity: .25; transform: scale(.8); } 40% { opacity: 1; transform: scale(1); } }
body[data-agent="on"] .msg.pending.awaiting .pending-dots { display: inline-block; }
.pending-off { display: none; }
body[data-agent="off"] .msg.pending.awaiting .pending-off { display: block; margin-top: 4px; padding: 6px 8px; border-radius: 6px; background: var(--warn-soft); color: var(--warn-text); line-height: 1.45; }
.pending-off code { font: 11px var(--mono); }
.msg.arrived { animation: msg-in .35s ease-out; }
@keyframes msg-in { from { opacity: 0; transform: translateY(4px); } }
.thread.flash { animation: thread-flash 1.6s ease-out; }
@keyframes thread-flash { 0%, 40% { box-shadow: 0 0 0 3px var(--accent-soft), 0 0 0 1px var(--accent); } 100% { box-shadow: 0 1px 2px rgba(0,0,0,.04); } }
.comment-form { display: grid; gap: 8px; padding: 10px; border: 1px solid var(--accent); border-radius: var(--radius); background: var(--pane); margin-bottom: 10px; }
.composer-head { display: flex; align-items: baseline; gap: 8px; }
.composer-on { flex: 1; min-width: 0; margin: 0; font-size: 12px; font-weight: 600; color: var(--muted); }
/* Under the threads, at the foot of the tab, like the reply form of an open thread. On a short
   panel it gives way and scrolls, and its buttons stay in view at its foot. */
.composer-slot:has(> :not([hidden])) { flex: 0 1 auto; max-height: 70%; overflow: auto; margin: 0 -14px; padding: 8px 14px 0; border-top: 1px solid var(--line); }
.composer-slot .form-row { position: sticky; bottom: 0; margin-bottom: -8px; padding: 4px 0 8px; background: var(--pane); }
.composer-on b { color: var(--fg); font-weight: 600; }
.composer-quote { margin: 0; max-height: 60px; overflow: hidden; padding: 2px 8px; border-radius: 4px; background: var(--hi); color: var(--fg); font: 12px var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
.composer-note { margin: 0; font-size: 12px; color: var(--warn-text); }
.comment-form textarea { border: 0; padding: 2px 4px; background: transparent; }
.comment-form textarea:focus-visible { outline: none; }
.form-row { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
textarea { width: 100%; font: inherit; font-size: 13px; padding: 7px 9px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); background: var(--pane); color: var(--fg); resize: vertical; }

`

/** The rows that start a comment, and the control that shows a place. */
export const TOP_COMMENT_CSS = `\
.show-in { color: var(--accent); }
.thread > .show-in { margin: 4px 0 0 24px; }
.here { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.here-name { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; font-size: 13px; }
.here-name b { font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.here-name :is(.more-n, .chip) { flex: none; }
/* The line above names the item already; print leaves the line out. */
@media screen { .node.on > .node-title { display: none; } }
.filters { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.filter { padding: 3px 10px; border: 1px solid var(--line-strong); border-radius: 999px; background: var(--pane); color: var(--muted); font-size: 12px; cursor: pointer; }
.filter[aria-pressed="true"] { background: var(--fg); color: var(--pane); border-color: var(--fg); }
#right:not([data-thread])[data-filter="draft"] .thread:not(.draft), #right:not([data-thread])[data-filter="waiting"] .thread:not(.waiting), #right:not([data-thread])[data-filter="new"] .thread:not(:has(.msg.unread)) { display: none; }
#right:not([data-thread])[data-filter="draft"] .node:not(.on):not(:has(.thread.draft)), #right:not([data-thread])[data-filter="waiting"] .node:not(.on):not(:has(.thread.waiting)), #right:not([data-thread])[data-filter="new"] .node:not(.on):not(:has(.msg.unread)) { display: none; }
`

/** renderComments: every section's list, the counts, and the Threads tab's rows. */
export const COMMENTS_JS = `\
  // ---- comments: each section lists comments on itself and on nodes inside it
  function renderComments() {
    let items = 0, doc = 0;
    $$('[data-comments]').forEach((box) => {
      const sec = box.dataset.comments;
      const mine = answers.comments.filter((c) => (DATA.sectionOf[c.node] || c.node) === sec);
      // The whole document counts messages: its conversation is one running thread.
      if (sec === DATA.doc) doc = mine.reduce((n, c) => n + 1 + (c.replies || []).length, 0); else if (box.closest('#right')) items += mine.length;
      // The Finish review summary ends the whole document's conversation, as the reviewer's message with the verdict.
      const fin = sec === DATA.doc && answers.finished && answers.summary ? '<li class="thread chat finish-note">' + msgHtml({ from: 'reviewer', text: answers.summary, at: answers.finished, action: answers.verdict === 'approved' ? 'approved' : 'changes requested' }) + '</li>' : '';
      box.classList.toggle('has', mine.length > 0 || !!fin);
      const node = box.closest('.node'); if (node) node.classList.toggle('has', mine.length > 0);
      const run = sec === DATA.doc && chatThread();
      redraw(box, () => { $('.comment-list', box).innerHTML = mine.map((c) => threadHtml(c, sec, c === run)).join('') + fin; });
    });
    showThread(); tabCount('threads', items); tabCount('doc', doc);
    renderTree(); renderHere();
    updateSendAll(); renderReviewState(); renderIntro();
    renderViewer(); renderRects();
    paintQuotes();
    scheduleUnread();
  }
  /** Point a Show in page control at a place, and name the place. */
  function showsPlace(b, of, name, words = 'Show in page') { b.dataset.show = of; b.title = words + ': ' + name; b.setAttribute('aria-label', b.title); }
  /** The selected item in one line: its number, its title and its kind. */
  function nameHere() {
    const t = DATA.nodeTitles[selected] || selected, rg = $('#left .rg[data-node="' + CSS.escape(selected) + '"]'), h = $('#node-' + CSS.escape(selected) + ' > .node-title');
    // A section's hidden title is "2. Its title".
    const n = rg ? rg.dataset.n : h && h.textContent.endsWith('. ' + t) ? h.textContent.slice(0, -t.length - 2) : '';
    const m = pop && pop.id === selected ? pop.el : moreOf(selected), kind = m && $('.kicker [class*="kind-"]', m);
    $('#here-name').innerHTML = (n ? '<span class="more-n">' + esc(n) + '</span>' : '') + '<b title="' + esc(t) + '">' + esc(t) + '</b>' + (kind ? kind.outerHTML : '');
  }
  /** The Threads tab's rows around the sections: On this item, Elsewhere, and the empty line. */
  function renderHere() {
    const sec = selected && DATA.sectionOf[selected]; const on = !!sec && sec !== DATA.doc;
    $('#here').hidden = !on; $('#comment-here').dataset.commentOn = on ? sec : ''; if (on) showsPlace($('#show-here'), 'n:' + selected, DATA.nodeTitles[selected] || DATA.nodeTitles[sec] || sec);
    if (on) nameHere(); popCounts();
    const others = $$('#right > .node.has:not(.on)').length;
    const el = $('#right > .elsewhere'); if (el) el.hidden = !on || !others;
    const em = $('#right > .empty'); if (em) em.hidden = on || others > 0;
  }

`

/** The one comment box: opening it on an item or the whole document, sending, and deleting threads. */
export const COMMENT_FORMS_JS = `\
  const composer = $('#composer');
  // composeOn: the words or the region the form is on, or null for an item.
  let composerFrom = null, composeOn = null;
  // formFor: what the text in the form was typed for: {key, sec, node, name, found}, found when its words are on the page. kept: text typed for other places, by key.
  let formFor = null; const kept = new Map();
  /** Point the form at a place. Text typed for another place stays with that place and comes back there; other words of the same item count as the same place. */
  function aimForm(sec, on, node) {
    const ta = $('textarea', composer), key = (on ? on.selector.type : 'item') + ' ' + node;
    if (formFor && formFor.key !== key) {
      if (ta.value.trim()) kept.set(formFor.key, { ...formFor, text: ta.value });
      const was = kept.get(key); ta.value = was ? was.text : ''; kept.delete(key);
    }
    composeOn = on; composer.dataset.on = sec;
    formFor = { key, sec, node, found: !!on && on.selector.type === 'TextQuoteSelector' && resolveQuote(on).length > 0, name: node.startsWith('f:') ? vpath : DATA.nodeTitles[node] || node };
    $('#composer-on').textContent = formFor.name;
    const show = $('#composer-show'); setCtl(show, node.startsWith('f:') ? 'Show in file' : 'Show in page');
    showsPlace(show, 'c:', formFor.name, show.textContent); show.hidden = !placeOf('c');
  }
  /** A rewrite removed what the open form is on. Words: it is on their item now. The item itself: on its section. It shows so. */
  function widenForm() {
    const ta = $('textarea', composer), text = ta.value, at = ta.selectionStart, gone = formFor.key, stays = !!DATA.sectionOf[formFor.node];
    aimForm(formFor.sec, null, stays ? formFor.node : formFor.sec); kept.delete(gone);
    const lead = ta.value ? ta.value + '\\n\\n' : ''; ta.value = lead + text; ta.setSelectionRange(lead.length + at, lead.length + at);
    $('#composer-quote').hidden = true; $$('.region.draft').forEach((b) => b.remove());
    $('#composer-note').textContent = stays ? 'The quoted words changed; this is now on the whole item' : 'What this was on is gone; it is now on the item around it'; $('#composer-note').hidden = false;
  }
  /**
   * Open the form. on: {node, selector, el, back, crop} for words or a region, else null for the
   * item sec. label names the words or the region. back takes the focus when the form closes.
   */
  function openForm(sec, on, label) {
    if (!composer.contains(document.activeElement)) composerFrom = (on && on.back) || document.activeElement;
    $$('.region.draft').forEach((b) => { if (!on || b !== on.el) b.remove(); });
    aimForm(sec, on, on ? on.node : selected || sec);
    $('#composer-quote').textContent = label || ''; $('#composer-quote').hidden = !label; $('#composer-note').hidden = true;
    const inFile = body.classList.contains('viewing');
    $(inFile ? '#viewer-composer' : '#composer-slot').append(composer);
    if (!inFile) { closeThread(); setTab('threads'); openRight(true); }
    composer.hidden = false; paintQuotes(); $('textarea', composer).focus();
  }
  /** The comment button and c: a thread on an item's section. The whole document's comments go in its conversation. */
  function openComposer(sec) {
    if (sec === DATA.doc) { openChat(); return; }
    // A node inside this section stays selected (a region): the comment goes to it, not to the section.
    if (!(selected && DATA.sectionOf[selected] === sec)) select(sec, { from: 'right' });
    openForm(sec, null);
  }
  /** Close the form; keep: the words stay for the next time it opens. */
  function closeComposer(keep) {
    if (!keep) $('textarea', composer).value = '';
    if (composer.hidden) return;
    composer.hidden = true; composeOn = null; $$('.region.draft').forEach((b) => b.remove()); paintQuotes();
  }
  /** Esc and Cancel: focus goes back to what opened the form, else to the selected item. */
  function composerBack() {
    const inFile = body.classList.contains('viewing');
    focusBack(composerFrom, inFile ? $('#viewer-close') : selected && $('#left [data-node="' + CSS.escape(selected) + '"]') || $('#tab-threads'));
  }
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-comment-on]');
    if (btn && btn.dataset.commentOn) { e.stopPropagation(); openComposer(btn.dataset.commentOn); return; }
    if (e.target.closest('#composer .cancel')) { e.stopPropagation(); closeComposer(); composerBack(); }
  }, true);
  /** A sheet (Settings, the palette, Finish, Export), the lightbox or the file viewer is open: c and m wait. */
  function overlayOpen() { return body.classList.contains('viewing') || sheetOpen() || !lightbox.hidden; }
  function sheetOpen() { return !!$('.sheet:not([hidden])'); }
  // c with no words selected comments on the selected item. With words, their own handler has taken it by now.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'c' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e) || overlayOpen() || String(getSelection()).trim()) return;
    const sec = selected && DATA.sectionOf[selected]; if (!sec) return;
    e.preventDefault(); openComposer(sec);
  });
  /** Esc: close the form when it shows, and keep the words. True when it did. A form behind a closed dock stays for when the dock opens. */
  const formShows = () => composer.getClientRects().length > 0;
  function leaveForm() {
    if (!formShows()) return false;
    const a = document.activeElement, had = a === body || composer.contains(a);
    closeComposer(true); if (had) composerBack(); return true;
  }
  composer.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); leaveForm(); } });
  composer.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('textarea', composer).value.trim(); if (!text) return;
    const on = composeOn;
    // The item the form names, whatever is selected by now.
    const node = formFor.node;
    // Send is the default: a comment goes to the agent as it is added. Save draft keeps it private.
    const now = new Date().toISOString(); const draft = e.submitter && e.submitter.value === 'draft';
    const id = 'c' + rid(), inFile = node.startsWith('f:'); closeComposer();
    if (inFile) composerBack(); getSelection().removeAllRanges();
    const add = (crop) => {
      answers.comments.push({ id, node, ...(on ? { selector: on.selector, ...(crop ? { crop } : {}), text } : { text, ...(crop ? { crop } : {}) }), at: now, ...(draft ? {} : { sent: now }) });
      renderComments(); DATA.questions.forEach((q) => markAnswered(q.id)); save(); if (!draft) notice(sentNote());
      if (inFile) { flashThread(id); return; }
      // The new thread opens where the form was: it says whether an agent will see it.
      const a = document.activeElement; goToThread(id, false); if (a === body || composer.contains(a)) focusBack(on && on.back, body.classList.contains('lb-open') ? $('#lightbox > .x-btn') : $('#thread-back'));
    };
    // A region saves a crop of it first, so the agent never reads the comment without it: the box
    // the reviewer drew, or one the agent marked.
    const rg = !on && hosted && $('#left .rg[data-node="' + CSS.escape(node) + '"]');
    const st = rg && rg.style, crop = on ? on.crop : rg && cropOf(rg.closest('.fig-stage'), { x: parseFloat(st.left), y: parseFloat(st.top), w: parseFloat(st.width), h: parseFloat(st.height) });
    if (crop) crop.then((b) => (b ? uploadCrop(id, b) : null)).then(add); else add(null);
  });
  // ---- the whole document's conversation: one running thread, the newest sent comment on the document.
  // A message is a reply in it, or starts it; the agent reads and answers it like any thread.
  const chat = $('#chat'), chatIn = $('textarea', chat);
  function chatThread() { for (let i = answers.comments.length; i--;) { const c = answers.comments[i]; if (c.sent && onWholeDoc(c, DATA.doc)) return c; } return null; }
  const chatEnd = () => { const p = $('#docpane'); p.scrollTop = p.scrollHeight; };
  function openChat() { setTab('doc', true); openRight(true); chatEnd(); chatIn.focus(); }
  chat.addEventListener('submit', (e) => {
    e.preventDefault(); const text = chatIn.value.trim(); if (!text) return;
    const now = new Date().toISOString(); const c = chatThread();
    if (c) { (c.replies = c.replies || []).push({ id: rid(), from: 'reviewer', text, at: now, sent: now }); delete c.reviewerAck; }
    else answers.comments.push({ id: 'c' + rid(), node: DATA.doc, text, at: now, sent: now });
    chatIn.value = ''; chatIn.style.height = '';
    renderComments(); save(); notice(sentNote()); chatEnd();
  });
  chatIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); chat.requestSubmit(); } });
  function fitChat() { chatIn.style.height = 'auto'; chatIn.style.height = chatIn.scrollHeight + 2 + 'px'; }
  chatIn.addEventListener('input', fitChat);
  // m opens the conversation from anywhere.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'm' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || isTyping(e) || overlayOpen()) return;
    e.preventDefault(); openChat();
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-delete]'); if (b) deleteThread(b.dataset.delete, !e.detail);
  });
  // A deleted thread leaves the page at once and the answers file when its Undo has gone. Until
  // then every save still holds it (withHeld): the server takes no agent's reply from a page, so a
  // thread that was deleted there and put back would come back without them.
  let held = null;
  /** byKey: the focus goes to Undo, which a pointer has no need of. */
  function deleteThread(id, byKey) {
    const i = answers.comments.findIndex((c) => c.id === id); if (i < 0) return;
    letGo(); const it = held = { c: answers.comments[i], i };
    answers.comments.splice(i, 1); renderComments();
    notice(it.c.sent ? 'Thread deleted' : 'Draft deleted', false, { label: 'Undo', run: () => { if (held !== it) return; answers.comments = withHeld(answers).comments; held = null; renderComments(); goToThread(id); }, end: () => { if (held === it) letGo(); } });
    if (byKey) $('#notice button').focus(); else if (document.activeElement === body) focusBack($('#tab-' + tab), $('#viewer-close'));
  }
  /** The deleted thread goes for good. */
  function letGo() { if (held) { held = null; save(); } }
  /** The answers with the deleted thread back in its place, unless a reply that came in meanwhile has brought it back. */
  function withHeld(a) {
    if (!held || a.comments.some((c) => c.id === held.c.id)) return a;
    const comments = a.comments.slice(); comments.splice(held.i, 0, held.c); return Object.assign(dict(a), { comments });
  }
  // The Threads filters: all, new replies, waiting on the agent, drafts.
  $('#filters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]'); if (!b) return;
    $$('[data-filter]', $('#filters')).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    if (b.dataset.filter) right.dataset.filter = b.dataset.filter; else delete right.dataset.filter;
  });

`
/** Threads: replies and sending. */
export const THREADS_JS: string = /* @__PURE__ */ (() => `\
  const AGENT_ICON = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1l1.6 4.4L14 7l-4.4 1.6L8 13l-1.6-4.4L2 7l4.4-1.6z"/></svg>';
  /**
   * Rebuild the reply forms inside el without losing what the reviewer is typing: each form's
   * draft comes back, and so do the focus and caret of the one being typed in, or a focused row.
   */
  function redraw(el, build) {
    const key = (f) => f.dataset.replyComment ? 'c:' + f.dataset.replyComment : 'q:' + f.dataset.replyAsk;
    const drafts = new Map(); $$('.reply-form', el).forEach((f) => { const v = $('textarea', f).value; if (v) drafts.set(key(f), v); });
    const af = document.activeElement && el.contains(document.activeElement) ? document.activeElement.closest('.reply-form') : null;
    const at = af ? key(af) : null; const caret = af ? $('textarea', af).selectionStart : 0;
    const held = ['open-thread', 'ack-comment'].map((k) => document.activeElement.closest('[data-' + k + ']') && el.contains(document.activeElement) && '[data-' + k + '="' + CSS.escape(document.activeElement.closest('[data-' + k + ']').getAttribute('data-' + k)) + '"]').find(Boolean);
    build();
    if (held && $(held, el)) $(held, el).focus({ preventScroll: true });
    $$('.reply-form', el).forEach((f) => {
      const ta = $('textarea', f); const k = key(f);
      if (drafts.has(k)) ta.value = drafts.get(k);
      if (k === at) { ta.focus({ preventScroll: true }); ta.setSelectionRange(caret, caret); }
    });
  }
  // ---- threads: a comment, an ask or a note is the root; the agent's answers and the reviewer's replies sit under it
  /** An answers file timestamp as "YYYY-MM-DD HH:MM", escaped: the answers file is input, not markup. */
  // An answers file timestamp as YYYY-MM-DD HH:MM, from any value.
  function clock(at) { return String(at || '').slice(0, 16).replace('T', ' '); }
  function timeText(at) { return esc(clock(at)); }
    function threadState(root) { const replied = agentReplied(root); const agentSeen = acked(root, 'agent'); return { replied, agentSeen, awaiting: !!root.sent && !replied && !agentSeen }; }
  /**
   * Who wrote an item (lib/who.ts has the same rule): the reader's own as You or Your agent,
   * anyone else's as their name or "<name>'s agent", and an item from before names as fallback.
   */
  function whoText(w, fallback) {
    if (!w) return fallback;
    const me = window.parleyMe;
    if (me && w.id === me.id) return w.agent ? 'Your agent' : 'You';
    const n = String(w.name || '').trim();
    return w.agent ? (n ? n + "'s agent" : 'Agent') : n || fallback;
  }
  function msgHtml(m, key, thread) {
    const agent = m.from === 'agent'; const line = agent ? agentLine(m.by) : '';
    // An agent signs with its model and harness. Another person's agent keeps that person's name in front.
    const whose = agent && m.who && m.who.name && !(window.parleyMe && m.who.id === window.parleyMe.id) ? whoText(m.who, '') : '';
    const label = agent ? [whose, line].filter(Boolean).join(' · ') || 'Agent' : whoText(m.who, 'You');
    const tip = agent && !line ? label + ': it did not say which model it is' : label;
    const other = line && DATA.author && !sameAgent(m.by, DATA.author) ? '<span class="not-author" title="' + esc('The document was written by ' + DATA.author.line) + '">Not the author</span>' : '';
    // An agent message carries its id, so the page can mark it seen and step to it with u.
    const attrs = agent && m.id ? ' data-msg="' + esc(m.id) + '" tabindex="-1"' : '';
    const cls = 'msg ' + (agent ? 'agent' : 'reviewer') + (key && agent && arrived(key) ? ' arrived' : '') + (isUnread(m, thread) ? ' unread' : '');
    return '<div class="' + cls + '"' + attrs + '>' + (agent ? '<span class="avatar agent" title="' + esc(tip) + '">' + AGENT_ICON + '</span>' : '<span class="avatar">' + esc(label.slice(0, 1).toUpperCase()) + '</span>') + '<div class="msg-body"><div class="meta"><span class="who" title="' + esc(tip) + '">' + esc(label) + '</span>' + other + '<time>' + timeText(m.at) + '</time>' + (m.action ? '<span class="action ' + esc(m.action) + '">' + esc(m.action) + '</span>' : '') + '</div><div class="text">' + (m.plain ? esc(m.text) : md(m.text, true)) + '</div></div></div>';
  }
  /**
   * Whether the agent message at key just arrived. A thread can be redrawn more than once in one
   * update (hydrateChoices marks each question twice), so "just" is a short window from the first
   * sight, not a single render, or the second redraw would strip the fade-in.
   */
  function arrived(key) { if (!seen.has(key)) seen.set(key, primed ? Date.now() : 0); return Date.now() - seen.get(key) < 400; }
  /**
   * Where the agent's reply will land while a sent thread waits on it. A waiting one carries both
   * states, and body[data-agent] (setListening) shows one: pulsing dots while an agent listens, or
   * a warning with the command that starts one while none does.
   */
  function pendingHtml(seen) {
    if (seen) return '<div class="msg pending"><span class="pending-text">Seen by the agent</span></div>';
    return '<div class="msg pending awaiting"><span class="pending-text">${icon('clock')}Waiting for a reply</span><span class="pending-dots" title="An agent is listening" aria-hidden="true"><i></i><i></i><i></i></span><span class="pending-off">No agent is listening, so this waits until one is. Your message is saved. Ask your agent to listen again: <code>parley answers ' + esc(DATA.doc) + ' --wait</code><button type="button" class="quiet" data-copy-listen title="Copy the command">${ctl('copy', 'Copy')}</button></span></div>';
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy-listen]'); if (!b) return;
    try { await navigator.clipboard.writeText('parley answers ' + DATA.doc + ' --wait'); copied(b); }
    catch { const sel = getSelection(); sel.selectAllChildren(b.previousElementSibling); }
  });
  function repliesHtml(id, root) { const r = root.replies || []; return r.map((m, i) => msgHtml(m, id + ':' + i + ':' + (m.at || ''), r)).join('') + (root.sent ? (st => st.awaiting ? pendingHtml() : st.agentSeen && !st.replied ? pendingHtml(true) : '')(threadState(root)) : ''); }
  /** The reply box; extra is a button after Reply. */
  function replyFormHtml(attr, extra) { return '<form class="reply-form say' + (extra ? ' has-extra' : '') + '" ' + attr + '><span class="reply-label" aria-hidden="true">Reply in this thread</span><span class="avatar">Y</span><textarea rows="1" placeholder="Reply…" aria-label="Reply in this thread"></textarea><button type="submit" class="primary" title="Reply (Enter)">${ctl('send', 'Reply')}</button>' + (extra || '') + '</form>'; }
  /** The reviewer's Seen toggle on a thread the agent has written in: examined, no reply needed. attr names the thread. */
  function ackHtml(t, attr) { if (!t.sent || !(t.replies || []).some((m) => m.from === 'agent')) return ''; const on = acked(t, 'reviewer'); return '<button type="button" class="quiet ack" ' + attr + ' aria-pressed="' + on + '" title="' + (on ? 'You marked this seen. Click to unmark' : 'Mark seen without a reply') + '">' + (on ? '${ctl('check', 'Seen')}' : '${ctl('check', 'Mark seen')}') + '</button>'; }
  /** chat: the whole document's running thread, answered from the message box under it, so it has no reply box. */
  function threadHtml(c, sec, chat) {
    const who = c.who ? whoText(c.who, 'You') : String(c.by || 'You');
    const quote = c.selector && c.selector.type === 'FragmentSelector' ? '<span class="quote region-chip">${icon('region')}' + regionLabel(c) + '</span>' : c.selector ? '<span class="quote' + (resolveQuote(c).length ? '"' : ' orphan" title="These words are not there any more"') + '>“' + esc(cut(c.selector.exact, 120)) + '”</span>' : '';
    const state = !c.sent ? '<span class="state draft">${icon('pencil')}Draft</span>' : '';
    const root = '<div class="msg reviewer root"><span class="avatar" title="' + esc(who) + '">' + esc(who.slice(0, 1).toUpperCase()) + '</span><div class="msg-body"><div class="meta"><span class="who">' + esc(who) + '</span><time>' + timeText(c.at) + '</time>' + state + (c.node !== sec ? '<span class="for">on ' + esc(DATA.nodeTitles[c.node] || c.node) + '</span>' : '') + '</div>' + quote + '<div class="text">' + md(c.text, true) + '</div></div></div>';
    const del = '<button type="button" class="quiet delete" data-delete="' + esc(c.id) + '" title="' + (c.sent ? 'Delete thread' : 'Delete draft') + '">' + (c.sent ? '${ctl('trash', 'Delete thread')}' : '${ctl('trash', 'Delete draft')}') + '</button>';
    const tail = chat ? '<div class="foot say">' + del + ackHtml(c, 'data-ack-comment="' + esc(c.id) + '"') + '</div>' : c.sent ? replyFormHtml('data-reply-comment="' + esc(c.id) + '"', ackHtml(c, 'data-ack-comment="' + esc(c.id) + '"')) + '<div class="foot say">' + del + '</div>' : '<div class="foot say">' + del + '<button type="button" class="quiet send" data-send-comment="' + esc(c.id) + '" title="Send to agent">${ctl('send', 'Send to agent')}</button></div>';
    // The whole document has no place to show. In the file viewer a thread's place is its words or its region.
    const file = c.node.startsWith('f:'), words = file ? 'Show in file' : 'Show in page';
    const show = (file ? isRegion(c) || (c.selector && resolveQuote(c).length) : sec !== DATA.doc) ? '<button type="button" class="show-in" data-show="' + (file ? 'f:' : 't:') + esc(c.id) + '" title="' + esc(file ? words : words + ': ' + (DATA.nodeTitles[c.node] || c.node)) + '">${icon('locate')}<span class="w">' + words + '</span></button>' : '';
    const st = c.sent ? threadState(c) : null; const n = 1 + (c.replies || []).length;
    // The list's row opens the thread by this button; its name ends with what the thread says.
    const row = chat || !DATA.sectionOf[c.node] ? '' : '<button type="button" class="thread-open" data-open-thread="' + esc(c.id) + '"><span class="row-new">New reply · </span>' + (!c.sent ? '${icon('pencil')}Draft' : (st.awaiting ? '${icon('clock')}Waiting for a reply · ' : '') + n + (n === 1 ? ' message' : ' messages')) + ' · Open<span class="sr-only"> the thread: ' + esc(c.text.length > 80 ? c.text.slice(0, 77) + '…' : c.text) + '</span></button>';
    return '<li class="thread' + (chat ? ' chat' : '') + (row && c.id === right.dataset.thread ? ' thread-on' : '') + (!c.sent ? ' draft' : st.awaiting ? ' waiting' : '') + '" data-comment="' + esc(c.id) + '">' + root + show + repliesHtml(c.id, c) + tail + row + '</li>';
  }
  // A reply is sent as it is added; Enter sends, Shift+Enter breaks a line.
  document.addEventListener('submit', (e) => {
    const form = e.target.closest('.reply-form'); if (!form) return;
    e.preventDefault(); const ta = $('textarea', form); const text = ta.value.trim(); if (!text) return;
    const now = new Date().toISOString(); const m = { id: rid(), from: 'reviewer', text, at: now, sent: now };
    if (form.dataset.replyComment) { const c = answers.comments.find((x) => x.id === form.dataset.replyComment); if (!c) return; (c.replies = c.replies || []).push(m); delete c.reviewerAck; ta.value = ''; renderComments(); }
    else { const a = answers.choices[form.dataset.replyAsk]; if (!a) return; (a.replies = a.replies || []).push(m); delete a.reviewerAck; ta.value = ''; markAnswered(form.dataset.replyAsk); }
    save(); notice(sentNote());
  });
  // Seen marks a thread examined without a reply; the agent sees the mark. A new agent message voids it, and so does the reviewer's own reply.
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ack-comment], [data-ack-ask]'); if (!b) return;
    const t = b.dataset.ackComment !== undefined ? answers.comments.find((x) => x.id === b.dataset.ackComment) : answers.choices[b.dataset.ackAsk]; if (!t) return;
    if (acked(t, 'reviewer')) delete t.reviewerAck; else t.reviewerAck = new Date().toISOString();
    renderComments(); if (b.dataset.ackAsk !== undefined) markAnswered(b.dataset.ackAsk); save();
  });
  document.addEventListener('keydown', (e) => { const ta = e.target.closest('.reply-form textarea'); if (ta && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ta.form.requestSubmit(); } });
  document.addEventListener('input', (e) => { const ta = e.target.closest('.reply-form textarea'); if (ta) { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; } });
`)()
