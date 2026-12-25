/**
 * Page status: the notice toast that confirms an action, the lines under the header (the page is
 * behind, the server is away, what the agent's last update changed), and whether an agent listens.
 */

/** The toast. */
export const NOTICE_HTML = `<div id="notice" class="notice" role="status" hidden></div>
<p id="item-hint" hidden>Press Enter for details and comments</p>`

/** Whether a listener waits on this document; shown only on a served page. */
export const LISTENER_HTML = `<span id="listener" class="listener" title="Whether the agent runs parley answers --wait or --notify on this document" hidden></span>`

/**
 * The lines under the header: the page is behind (the latest document cannot be loaded), the
 * server is away, and what the agent's last update changed.
 */
export const STALE_HTML = `<div id="stale" class="banner" role="status" hidden></div>
  <div id="away" class="banner" role="status" hidden></div>
  <div id="changes" class="banner changes" role="status" hidden><span class="changes-text"></span><button type="button" class="changes-close" title="Dismiss" aria-label="Dismiss">×</button></div>`

/** The look of the banner lines (these and Storybook's), the toast's place and look, and the listener. */
export const NOTICE_CSS = `\
.banner { width: 100%; font-size: 12.5px; padding: 6px 10px; border-radius: var(--radius-sm); background: var(--warn-soft); color: var(--warn-text); }
.banner.changes { display: flex; gap: 8px; align-items: baseline; background: var(--accent-soft); color: var(--fg); }
.banner.changes[hidden] { display: none; }
.banner.changes .changes-text { flex: 1; }
.banner.changes a { color: var(--accent); }
.banner.changes .changes-close { border: 0; background: transparent; padding: 0 4px; color: var(--muted); font-size: 15px; line-height: 1; cursor: pointer; }
.notice { position: fixed; z-index: 46; left: 50%; bottom: 24px; transform: translateX(-50%); width: max-content; max-width: calc(100vw - 32px); padding: 9px 14px; border-radius: 18px; background: var(--fg); color: var(--pane); font-size: 13px; box-shadow: var(--shadow); }
.notice button { margin-left: 8px; padding: 2px 10px; border: 1px solid currentColor; border-radius: 999px; background: none; color: inherit; font: 600 12.5px var(--sans); cursor: pointer; }
.listener { font-size: 11px; color: var(--muted); white-space: nowrap; }
.listener::before { content: ''; display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--line-strong); margin-right: 6px; vertical-align: 0; }
.listener.on { color: var(--ok-text); }
.listener.on::before { background: var(--ok); }
/* No agent listening while a thread waits on one: the footer says so too. */
body[data-agent="off"]:has(.msg.pending.awaiting) .listener { color: var(--warn-text); }
body[data-agent="off"]:has(.msg.pending.awaiting) .listener::before { background: var(--warn); }

`

/**
 * notice(text): show the toast for a few seconds, with a button in it when one is given. setStale(on): show or hide the behind-line,
 * setting its text on show so a screen reader announces it. setAway(on): the same for the line
 * that says the server is away. setListening(on): the listener label. showChanges(before, after):
 * the line that says what an update changed.
 */
export const NOTICE_JS = `\
  let noticeTimer, noticeAct = null; const noticeNext = [];
  /**
   * keepTimer: update a notice already showing without extending how long it stays. act: a button
   * in the notice, {label, run, end}. That notice stays 5 s, and longer under the pointer or with
   * the focus in it; other notices wait for it and then show in turn, and end runs when it goes with no press.
   */
  function notice(text, keepTimer, act) {
    if (noticeAct && !act) { if (!noticeNext.includes(text)) noticeNext.push(text); return; }
    const n = $('#notice'); const showing = !n.hidden; n.textContent = text; n.hidden = false;
    noticeAct = act || null;
    if (act) { const b = document.createElement('button'); b.type = 'button'; b.textContent = act.label; b.addEventListener('click', () => { act.run(); hideNotice(); }); n.append(' ', b); }
    // It sits over the box a message is typed in, not on it.
    n.style.bottom = ''; const r = n.getBoundingClientRect(), box = $$('#chat, .thread-on > .reply-form').map((x) => x.getBoundingClientRect()).find((x) => x.height && x.top < r.bottom && x.bottom > r.top && x.left < r.right && x.right > r.left);
    if (box) n.style.bottom = innerHeight - box.top + 8 + 'px';
    if (keepTimer && showing && !act) return;
    clearTimeout(noticeTimer); noticeTimer = setTimeout(noticeOver, act ? 5000 : 3500);
  }
  function noticeOver() {
    if (!noticeAct) { hideNotice(); return; }
    if ($('#notice').matches(':hover, :focus-within')) { noticeTimer = setTimeout(noticeOver, 1000); return; }
    const end = noticeAct.end; hideNotice(); end();
  }
  function hideNotice() {
    const n = $('#notice'), had = n.contains(document.activeElement);
    clearTimeout(noticeTimer); n.hidden = true; noticeAct = null;
    if (had) focusBack(null, isOpen('right') ? $('#tab-' + tab) : $('#talk'));
    if (noticeNext.length) notice(noticeNext.shift());
  }
  function setStale(on) {
    const s = $('#stale'); if (s.hidden === !on) return;
    // The server's error page for the document gives the reason.
    s.innerHTML = on ? 'Can&#39;t load the latest version of this document. Showing the last one, retrying. <a href="' + BASE + '/d/' + encodeURIComponent(DATA.doc) + '" target="_blank" rel="noopener">Why?</a>' : '';
    s.hidden = !on;
  }
  // away: the page cannot reach the server. Sends and the verdict are kept in this browser and go when it is back.
  let away = false, awayTimer = 0;
  /** The stream dropped (on) or opened (off). The line waits AWAY_MS, so a blip the stream recovers from shows nothing. */
  const AWAY_MS = 2500;
  function streamDown(on) {
    // A failed reconnect inside the wait keeps the first drop's timer.
    if (on) { if (!away && !awayTimer) awayTimer = setTimeout(() => { awayTimer = 0; setAway(true); }, AWAY_MS); return; }
    clearTimeout(awayTimer); awayTimer = 0; setAway(false);
  }
  function setAway(on) {
    if (away === on) return;
    away = on;
    const s = $('#away');
    s.textContent = on ? "Can't reach the server. Your answers are kept in this browser. Send and Finish review queue until it is back." : '';
    s.hidden = !on;
    // Whether an agent listens is not known while the server is away.
    if (hosted) $('#listener').hidden = on;
    if (on) delete document.body.dataset.agent;
    updateSendAll();
  }
  function setListening(on) {
    const l = $('#listener'); if (!hosted) return;
    l.hidden = false; l.classList.toggle('on', on);
    l.textContent = on ? 'Agent listening' : 'No agent listening';
    // Waiting threads show dots or a warning from this (pendingHtml); losing the agent mid-wait is also said once.
    const was = document.body.dataset.agent; document.body.dataset.agent = on ? 'on' : 'off';
    if (was === 'on' && !on && $('.msg.pending.awaiting')) notice('The agent stopped listening. Your messages are saved; ask your agent to listen again');
  }
  /** When the agent gets what the reviewer just gave: '' for now, since one is listening or it is not known yet. */
  function agentWhen() { return !hosted ? 'Export your answers to give them to the agent' : away ? 'It goes to the agent when the server is back' : body.dataset.agent === 'off' ? 'The agent gets it when it listens again' : ''; }
  /** What a send says it did: sent, or kept, and until when. */
  function sentNote() { const when = agentWhen(); return !when ? 'Sent to the agent' : (!hosted ? 'Added. ' : away ? 'Queued. ' : 'Saved. ') + when; }
  /** Name what an update changed: questions changed, new and removed, each one a link where it still is. */
  function showChanges(before, after) {
    const was = new Map(before.questions.map((q) => [q.id, q.hash])); const now = new Set(after.questions.map((q) => q.id));
    const changed = after.questions.filter((q) => was.has(q.id) && was.get(q.id) !== q.hash);
    const added = after.questions.filter((q) => !was.has(q.id));
    const removed = before.questions.filter((q) => !now.has(q.id)).length;
    const n = (k, one, many) => k + ' ' + (k === 1 ? one : many);
    // The first part names the noun; the rest lean on it: "1 question changed, 1 new, 2 removed".
    const parts = [];
    if (changed.length) parts.push(n(changed.length, 'question changed', 'questions changed'));
    if (added.length) parts.push(parts.length ? added.length + ' new' : n(added.length, 'new question', 'new questions'));
    if (removed) parts.push(parts.length ? removed + ' removed' : n(removed, 'question removed', 'questions removed'));
    const link = (q) => '<a href="#" data-go-question="' + esc(q.id) + '">' + esc(q.prompt.length > 60 ? q.prompt.slice(0, 57) + '…' : q.prompt) + '</a>';
    const links = [...changed, ...added].slice(0, 5).map(link).join(' · ');
    $('.changes-text', $('#changes')).innerHTML = 'Updated by the agent' + (parts.length ? ': ' + esc(parts.join(', ')) + '.' : '.') + (links ? ' ' + links : '');
    $('#changes').hidden = false;
  }
  $('.changes-close').addEventListener('click', () => { $('#changes').hidden = true; });

`
