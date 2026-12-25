/**
 * The Threads tab's two views. The list shows a short row for each thread; a row opens its thread in
 * the same panel, with Back to the list where the reader left it. Every thread is whole in the page
 * at all times and the stylesheet shows the part a view needs, so unread marks, filters, typed
 * replies and print read the same elements in both.
 */

import { showBtn } from './icons.ts'

/** Over an open thread: Back, what the thread is on, and the way there. Outside the live region, so a rewrite keeps it. */
export const THREAD_HEAD_HTML = `<div class="thread-head" id="thread-head" hidden><button type="button" id="thread-back" title="Back to the list (Esc)"><span aria-hidden="true">‹ </span>All threads</button><span id="thread-about"></span>${showBtn('', ' id="thread-show"')}</div>`

/** Both views, on a screen only: print shows every thread whole. */
export const THREAD_VIEW_CSS = `\
/* The Threads tab: a list of short rows, or one open thread with its reply box kept in view */
.thread-open, .reply-label { display: none; }
.thread-head { display: flex; align-items: baseline; gap: 10px; margin: -4px 0 8px; }
#thread-back { padding: 4px 0; border: 0; background: none; font-size: 12.5px; cursor: pointer; }
#thread-back:hover { text-decoration: underline; }
#thread-back { flex: none; color: var(--accent); font-weight: 500; }
#thread-about { flex: 1; min-width: 0; text-align: right; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }
@media screen {
  #right:not([data-thread]) .comment-list { gap: 4px; }
  #right:not([data-thread]) .thread { padding: 8px 10px 8px 14px; border: 0; background: none; box-shadow: none; }
  #right:not([data-thread]) .thread:hover { background: var(--code-bg); }
  #right:not([data-thread]) .thread > :not(.root, .thread-open, .show-in), #right:not([data-thread]) .root > .avatar, #right:not([data-thread]) .root .meta { display: none; }
  #right:not([data-thread]) .root { display: block; }
  #right:not([data-thread]) .root::before { content: none; }
  #right:not([data-thread]) .root .quote { width: fit-content; max-width: 100%; margin: 0 0 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #right:not([data-thread]) .root .text { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; max-height: 3em; overflow: hidden; }
  #right:not([data-thread]) .root .text p { display: inline; }
  /* The row's button covers the row, so a press anywhere on it opens the thread. */
  #right .thread-open { display: block; max-width: calc(100% - 96px); margin: 3px 0 0; padding: 0; border: 0; background: none; color: var(--muted); font-size: 11.5px; text-align: left; cursor: pointer; }
  #right .thread-open:focus-visible { outline: none; }
  #right .thread-open::after { content: ''; position: absolute; inset: 0; border-radius: 10px; }
  #right .thread-open:focus-visible::after { outline: 2px solid var(--accent); outline-offset: -2px; }
  /* Over the row's own button, at its foot. */
  #right:not([data-thread]) .thread > .show-in { position: absolute; z-index: 1; right: 6px; bottom: 5px; padding: 2px 8px; border: 0; background: none; font-size: 12px; }
  #right:not([data-thread]) .thread > .show-in:hover { background: var(--accent-soft); }
  .thread-open .row-new { display: none; }
  /* One mark for each state, by shape as well as colour: a dot and bold words for a new reply, a clock for one waited on, a pencil and a dashed edge for a draft. */
  #right:not([data-thread]) .thread:has(.msg.unread)::before { content: ''; position: absolute; left: 0; top: 15px; width: 8px; height: 8px; border-radius: 50%; background: var(--accent); }
  .thread:has(.msg.unread) > .thread-open .row-new { display: inline; color: var(--accent); font-weight: 600; }
  #right:not([data-thread]) .thread.draft { outline: 1px dashed var(--line-strong); outline-offset: -1px; border-radius: 10px; }
  .thread-open svg { margin-right: 4px; vertical-align: -1.5px; }
  #panel-threads:has(> #right[data-thread]) > :not(.thread-head, #right), #right[data-thread] > p, #right[data-thread] .node:not(:has(.thread-on)), #right[data-thread] .node > :not(.comments), #right[data-thread] .thread:not(.thread-on), #right[data-thread] .thread-open, .thread-on > .show-in { display: none; }
  #right[data-thread] { padding-bottom: 0; }
  #right[data-thread] .node:has(.thread-on) { display: block; }
  #right[data-thread] .comments { margin: 0; }
  .thread-on { padding: 0; border: 0; background: none; box-shadow: none; }
  .thread-on > .reply-form { position: sticky; bottom: 0; z-index: 1; padding: 8px 0 12px; border-top: 1px solid var(--line); background: var(--pane); }
  .thread-on > .msg:has(+ .reply-form)::before { content: none; }
  .thread-on > .reply-form .reply-label { display: block; grid-column: 1 / -1; margin-bottom: 4px; color: var(--muted); font-size: 11.5px; font-weight: 600; }
  .thread-on > .foot { padding-bottom: 12px; }
}
`

/** openThread, closeThread and showThread, which puts the view back after a redraw. */
export const THREAD_VIEW_JS = `\
  // ---- the Threads tab: the list, or the one thread named by #right's data-thread
  // listAt: where the list was scrolled when the thread opened.
  let listAt = 0;
  const threadRow = (id) => $('#right li[data-comment="' + CSS.escape(id) + '"]');
  /** Show the open thread after a redraw, or the list when that thread is gone. */
  function showThread() {
    const id = right.dataset.thread, li = id && threadRow(id);
    if (id && !li) { closeThread(); return; }
    $$('#right .thread-on').forEach((x) => { if (x !== li) x.classList.remove('thread-on'); });
    $('#thread-head').hidden = !li; if (!li) return;
    li.classList.add('thread-on');
    const c = answers.comments.find((x) => x.id === id); const on = DATA.nodeTitles[c.node] || c.node;
    $('#thread-about').textContent = $('#thread-about').title = on; showsPlace($('#thread-show'), 't:' + id, on);
  }
  /** A thread's reply box, unless a finger would bring up the keyboard over the thread. */
  const replyBox = (li) => li && !matchMedia('(pointer: coarse)').matches && $('.reply-form textarea', li);
  /**
   * Open a thread of the Threads tab, at its first new reply or else at its end. It opens to
   * be read, so the focus goes to Back; focus: false leaves it.
   */
  function openThread(id, focus = true) {
    const li = threadRow(id); if (!li) return false;
    closeComposer(true);
    if (!right.dataset.thread) listAt = right.scrollTop;
    right.dataset.thread = id; showThread(); setTab('threads'); openRight(true); rectSelect(id);
    const n = $('.msg.unread', li); right.scrollTop = 0;
    right.scrollTop = n ? n.getBoundingClientRect().top - right.getBoundingClientRect().top - 8 : right.scrollHeight;
    if (focus) focusBack($('#thread-back'));
    return true;
  }
  /** Back to the list, where it was. focus: on the thread's row, wherever it is now; else only from inside the tab. True when a thread was open. */
  function closeThread(focus) {
    const id = right.dataset.thread; if (!id) return false;
    const had = $('#panel-threads').contains(document.activeElement);
    delete right.dataset.thread; showThread(); right.scrollTop = listAt;
    const li = threadRow(id); if (focus || had) focusBack(li && $('.thread-open', li), $('#tab-threads'));
    return true;
  }
  $('#thread-back').addEventListener('click', () => closeThread(true));
  // Capture: a press on a row opens its thread and does not also select the item under it.
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-open-thread]'); if (b) { e.stopPropagation(); openThread(b.dataset.openThread); } }, true);
  // Esc anywhere in the open thread, its reply box included, goes back; what is typed stays.
  $('#panel-threads').addEventListener('keydown', (e) => { if (e.key === 'Escape' && closeThread(true)) e.stopPropagation(); });
`
