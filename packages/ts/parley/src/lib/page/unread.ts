/**
 * New replies: agent replies the reviewer has not seen. Each one has a dot on its message, its item
 * and its contents entry, and the status island counts them. `u` or the count steps to the next one. A
 * reply counts as seen once it has been in view for a second: at least half of it on screen, or,
 * for a reply taller than the screen, at least half the screen full of it. The mark is kept in this
 * browser and saved to the answers file (`seenReplies`) with the reviewer's next action; looking
 * alone writes nothing to the file. A reply with a later reviewer message in its thread counts as seen
 * without a mark: the reviewer wrote after it. A reply that arrives is said in the notice.
 */

/** The status island's count. Hidden while there is nothing new. */
export const UNREAD_HTML = `<button type="button" id="unread" class="quiet unread-count" title="Go to the next reply you have not seen (u)" hidden></button><button type="button" id="unseen" class="quiet unseen-count" title="Threads the agent wrote last in. Mark seen or a reply takes one off this count; press to go to the next" hidden></button>`

/** The dots and the count in the status island. */
export const UNREAD_CSS = `\
/* new replies: an accent dot on the message, its item and its contents entry */
.unseen-count { white-space: nowrap; border-radius: 999px; }
.unread-count { display: inline-flex; align-items: center; gap: 6px; border-radius: 999px; white-space: nowrap; }
.unread-count::before, .msg.unread .who::after, .nav-item.unread::after { content: ''; flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--accent); }
.msg.unread .who::after { display: inline-block; margin-left: 6px; vertical-align: 1px; }
.nav-item.unread::after { align-self: center; margin-left: auto; }
.tabs [role="tab"].unread::after, .q-link.unread .q-link-t::after { content: ''; display: inline-block; width: 7px; height: 7px; margin-left: 6px; border-radius: 50%; background: var(--accent); vertical-align: 1px; }
.q-pill.unread::before { content: ''; display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: currentColor; margin-right: 5px; vertical-align: 0; }

`

/** isUnread, the marks, the count, seeing a reply, and stepping to the next one. */
export const UNREAD_JS = `\
  // ---- new replies: agent replies the reviewer has not seen yet
  // thread is the messages of m's thread in order: a reviewer message after m means m was read.
  function isUnread(m, thread) { return unreadReply(m, thread, answers.seenReplies); }
  // The marks are kept in this browser too, so a reload with no action between still has them.
  const SEEN_KEY = 'parley:seen:' + DATA.doc;
  /** The marks of this browser that the answers file does not have yet, joined to the answers as read. Nothing is saved for it. */
  function recallSeen() {
    let here = null; try { here = JSON.parse(localStorage.getItem(SEEN_KEY)); } catch {}
    if (!here || typeof here !== 'object') return;
    const ids = new Set([...answers.comments, ...Object.values(answers.choices)].flatMap((t) => (t && t.replies) || []).map((m) => m.id)), marks = answers.seenReplies || dict(); let more = false;
    for (const [id, at] of Object.entries(here)) if (ids.has(id) && !Object.hasOwn(marks, id)) { marks[id] = String(at); more = true; }
    if (more) answers.seenReplies = marks;
  }
  function keepSeen(id) {
    const file = (serverCopy && serverCopy.seenReplies) || {}, here = Object.entries(answers.seenReplies).filter(([k]) => k === id || !Object.hasOwn(file, k));
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(Object.fromEntries(here.slice(-500)))); } catch {}
  }
  /** Each new reply on the page once, in page order. */
  function unreadReplies() {
    const ids = new Set();
    return $$('.msg.unread[data-msg]').filter((m) => !ids.has(m.dataset.msg) && ids.add(m.dataset.msg));
  }
  // Threads redraw many times in one update; the marks and the count are redone once after it.
  let unreadQueued = false;
  function scheduleUnread() { if (!unreadQueued) { unreadQueued = true; queueMicrotask(() => { unreadQueued = false; renderUnread(); }); } }
  // The new replies the last render counted; null until the first, which announces nothing.
  let unreadIds = null;
  let saidText = '', saidCount = 0;
  function renderUnread() {
    const list = unreadReplies(); const qs = new Set(), secs = new Set();
    // A reply that arrives is said in the notice, the page's one live region, after what it already says.
    const ids = new Set(list.map((m) => m.dataset.msg)); const fresh = unreadIds ? [...ids].filter((id) => !unreadIds.has(id)).length : 0; unreadIds = ids;
    // While that notice is up, further replies change its count; the text never repeats and the timer is not extended.
    if (fresh) { const n = $('#notice'); const total = (!n.hidden && n.textContent === saidText ? saidCount : 0) + fresh; saidCount = total; saidText = total === 1 ? 'New reply from the agent' : total + ' new replies from the agent'; notice(saidText, true); }
    for (const m of list) { const q = m.closest('.question'); if (q) qs.add(q.dataset.question); else { const box = m.closest('[data-comments]'); if (box) secs.add(box.dataset.comments); } }
    $$('.question[data-question]').forEach((q) => q.classList.toggle('unread', qs.has(q.dataset.question)));
    $$('#nav .nav-item[data-node]').forEach((n) => n.classList.toggle('unread', secs.has(n.dataset.node)));
    $$('.node[data-node]').forEach((n) => n.classList.toggle('unread', secs.has(n.dataset.node)));
    // The tab that holds a new reply gets a dot; so do a question's link and the conversation button.
    $$('[data-nav-question]').forEach((l) => l.classList.toggle('unread', qs.has(l.dataset.navQuestion)));
    $('#tab-questions').classList.toggle('unread', qs.size > 0);
    // The whole document's replies dot its own tab.
    $('#tab-threads').classList.toggle('unread', [...secs].some((s) => s !== DATA.doc));
    $('#tab-doc').classList.toggle('unread', secs.has(DATA.doc));
    $('#talk').classList.toggle('unread', list.length > 0); $('#talk-new').textContent = list.length ? ', new replies' : '';
    const b = $('#unread'); b.hidden = !list.length; b.textContent = list.length + (list.length === 1 ? ' new reply' : ' new replies');
    watchUnread(list); renderUnseen(); drawIsland(); marksSoon();
  }
  // A new reply shown for a second is seen. The observer finds the ones at least partly on screen; a closed pane is
  // on screen too, only hidden, so one shared timer checks them every quarter second. It runs only
  // while some reply is partly on screen, and each reply needs a whole second of being shown. Replies are
  // kept by message id, so a redraw that replaces the element keeps the time already spent looking.
  let unreadIo = null; const looking = new Map(), lookSince = new Map(); let lookTimer = 0;
  const shown = (m) => document.visibilityState !== 'hidden' && (!m.checkVisibility || m.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
  // Half the reply, or, when it is taller than the root, half a root of it. Measured from the
  // rects, clipped to the scroll root, so a tall reply scrolled in by hand counts; the observer
  // fires too rarely for that, so it only says which replies are at least partly on screen.
  function inView(m) {
    const root = m.closest('#left, .pane'); const r = root ? root.getBoundingClientRect() : { top: 0, bottom: innerHeight };
    const b = m.getBoundingClientRect(); const top = Math.max(b.top, r.top, 0), bottom = Math.min(b.bottom, r.bottom, innerHeight);
    const vis = Math.max(0, bottom - top);
    return vis > 0 && (vis >= 0.5 * b.height || vis >= 0.5 * (Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)));
  }
  function stopLooking(id) { looking.delete(id); lookSince.delete(id); if (!looking.size) { clearInterval(lookTimer); lookTimer = 0; } }
  function lookTick() {
    for (const [id, el] of [...looking]) {
      const m = el.isConnected ? el : unreadReplies().find((x) => x.dataset.msg === id);
      if (!m) { stopLooking(id); continue; }
      looking.set(id, m);
      if (!shown(m) || !inView(m)) { lookSince.delete(id); continue; }
      if (!lookSince.has(id)) lookSince.set(id, Date.now());
      if (Date.now() - lookSince.get(id) >= 1000) { stopLooking(id); markReplySeen(id); }
    }
  }
  if ('IntersectionObserver' in window) unreadIo = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const id = e.target.dataset.msg;
      if (!e.isIntersecting || !(e.intersectionRatio > 0)) { stopLooking(id); continue; }
      looking.set(id, e.target);
      if (!lookTimer) lookTimer = setInterval(lookTick, 250);
    }
  }, { threshold: [0, 0.5, 1] });
  function watchUnread(list) { if (!unreadIo) return; unreadIo.disconnect(); if (document.visibilityState !== 'hidden') list.forEach((m) => unreadIo.observe(m)); }
  // A hidden tab sees nothing; shown again, what is in view starts its second afresh.
  document.addEventListener('visibilitychange', () => { [...looking.keys()].forEach(stopLooking); watchUnread(unreadReplies()); });
  function markReplySeen(id) {
    if (answers.seenReplies && Object.hasOwn(answers.seenReplies, id)) return;
    const els = $$('.msg[data-msg="' + CSS.escape(id) + '"]'); if (!els.length) return;
    answers.seenReplies = answers.seenReplies || dict(); answers.seenReplies[id] = new Date().toISOString(); // saved with the reviewer's next action; looking alone writes nothing
    keepSeen(id);
    els.forEach((m) => m.classList.remove('unread'));
    const q = els.map((m) => m.closest('.question')).find(Boolean); if (q) markAnswered(q.dataset.question);
    scheduleUnread();
  }
  // Threads the agent wrote last in, that the reviewer has neither marked seen nor answered. The status island counts them; the count steps to the next.
  function unseenThreads() {
    const need = (t) => !!t && !!t.sent && (t.replies || []).length > 0 && agentReplied(t) && !acked(t, 'reviewer');
    return [...answers.comments.filter(need).map((c) => '[data-comment="' + CSS.escape(c.id) + '"]'), ...DATA.questions.filter((q) => need(answers.choices[q.id])).map((q) => '.question[data-question="' + CSS.escape(q.id) + '"]')];
  }
  let unseenAt = -1;
  function renderUnseen() {
    const n = unseenThreads().length; const b = $('#unseen');
    b.hidden = !n; b.textContent = n + ' not marked seen';
  }
  $('#unseen').addEventListener('click', () => {
    const list = unseenThreads(); if (!list.length) return;
    unseenAt = (unseenAt + 1) % list.length;
    const el = $(list[unseenAt]); const m = el && $$('.msg.agent[data-msg]', el).pop();
    if (m) showReply(m);
  });
  // u and the status island's count step through the new replies in page order, back to the first after the last.
  let unreadAt = null;
  function nextUnread() {
    const list = unreadReplies();
    if (!list.length) { notice('No new replies'); return; }
    const from = unreadAt && $('.msg[data-msg="' + CSS.escape(unreadAt) + '"]');
    const next = from && list.find((m) => m !== from && from.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (from && !next) notice('Back to the first new reply');
    showReply(next || list[0]);
  }
  function showReply(m) {
    for (let d = m.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
    // In the Threads list a reply shows only once its thread is open.
    const row = m.closest('#right li.thread'); if (row) openThread(row.dataset.comment, false); reveal(m);
    const pane = m.closest('.pane') || right;
    // The whole question or thread when it fits, else the reply itself.
    const box = m.closest('.question') || m.closest('.thread') || m;
    const at = box.getBoundingClientRect().height < pane.clientHeight - 40 ? box : m;
    pane.scrollTo({ top: at.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - 8 });
    box.classList.add('flash'); setTimeout(() => box.classList.remove('flash'), 1600);
    m.focus({ preventScroll: true });
    unreadAt = m.dataset.msg;
  }
  $('#unread').addEventListener('click', nextUnread);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'u' || e.metaKey || e.ctrlKey || e.altKey || body.classList.contains('viewing') || isTyping(e) || sheetOpen()) return;
    e.preventDefault(); nextUnread();
  });

`
