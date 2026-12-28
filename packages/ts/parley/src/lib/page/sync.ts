/**
 * Save and sync. The script PUTs answers to `/a/<doc>` when a server is present and falls back
 * to localStorage when it is not (a static file, an artifact) or cannot be reached; the event
 * stream announces rewrites, which are swapped into the open page. The tabs of one browser share
 * one stream, and a hidden tab holds none.
 */

/** Load, save, push, flushSave, catch-up, the event stream and re-reads. */
export const SYNC_JS = `\
  // ---- persistence: server first, browser storage second
  /** Answers as read: maps without a prototype, and the fields the page reads filled in. */
  function adopt(a) {
    a.choices = dict(a.choices);
    // An entry that is no comment, in a file written by hand, would stop every merge.
    a.comments = Array.isArray(a.comments) ? a.comments.filter((c) => c && typeof c === 'object') : [];
    const stamp = (x) => { if (x && typeof x === 'object') { if (typeof x.at !== 'string') x.at = ''; for (const m of Array.isArray(x.replies) ? x.replies : []) if (m && typeof m.at !== 'string') m.at = ''; } };
    for (const c of Object.values(a.choices)) { stamp(c); if (c && !Array.isArray(c.selected)) c.selected = []; }
    a.comments.forEach(stamp);
    if (a.seen) a.seen = dict(a.seen);
    if (a.seenReplies) a.seenReplies = dict(a.seenReplies);
    if (a.checks) a.checks = dict(a.checks);
    return a;
  }
  // ---- the copy in this browser: kept when a save fails or the page is left with a save unsent,
  // one per page load so two tabs never write over each other's. base is what the answers were
  // based on, version its ETag when it is the server's copy, folder the server's folder, kept
  // when it was written, and left marks a copy made on leaving while the server was up, whose
  // keepalive save most likely landed. blind marks one from a page that had not read the server's
  // answers yet: its base is what the page showed, which the server need not ever have had. sent is
  // the save that was out, with its cid, and leave the cid of the save made on leaving. Whether they
  // arrived is not known until the next load asks the log, from seq in logId (settle).
  const MINE = KEY + ':' + TAB;
  const COPY_MAX_AGE = 7 * 864e5;
  let inFlight = null, folder = null;
  /** Keep the answers in this browser; false when the browser refuses (storage full or blocked). */
  function keepLocal(left = false, leave = null) {
    try { localStorage.setItem(MINE, JSON.stringify({ answers, base: serverCopy, version: serverVersion, seq, logId, leave, ...(inFlight && { sent: inFlight, cid: saveCid }), folder, left, blind: hosted && !serverVersion, kept: Date.now() })); return true; } catch { return false; }
  }
  function dropLocal() { try { localStorage.removeItem(MINE); } catch {} }
  /**
   * The copies earlier page loads kept for this document, oldest first, and each key with its text. Any
   * document's copy older than COPY_MAX_AGE is removed, and so is one with no kept time. A copy
   * without a base is dropped.
   */
  function localCopies() {
    const copies = [], names = [], keys = [], old = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(KEY + ':') && k !== MINE) names.push(k);
        else if (k && k.startsWith('parley:answers:') && k !== MINE) try { const c = JSON.parse(localStorage.getItem(k)); if (!(Date.now() - c.kept < COPY_MAX_AGE)) old.push(k); } catch { old.push(k); }
      }
      for (const k of names) try { const text = localStorage.getItem(k); keys.push([k, text]); const c = JSON.parse(text); if (c && c.answers && c.base && Date.now() - c.kept < COPY_MAX_AGE) copies.push({ ...c, key: k }); } catch {}
    } catch {}
    forget(old);
    copies.sort((a, b) => String(a.answers.updated).localeCompare(String(b.answers.updated)));
    return { copies, keys };
  }
  /** The same, without those of another folder: a server on the same port may serve one with a document of the same id. */
  function ourCopies() {
    const { copies, keys } = localCopies();
    const other = new Set(copies.filter((c) => c.folder && folder && c.folder !== folder).map((c) => c.key));
    return { copies: copies.filter((c) => !other.has(c.key)), keys: keys.filter(([k]) => !other.has(k)) };
  }
  // Copies the first read took up, by key and text, to forget once the server or this page's own
  // copy has what they hold. One its tab has written again since is not forgotten.
  let taken = [];
  const copyText = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  function forgetRead(keys) { forget(keys.filter(([k, text]) => copyText(k) === text).map(([k]) => k)); }
  function forgetTaken() { forgetRead(taken); taken = []; }
  function forget(keys) { for (const k of keys) try { localStorage.removeItem(k); } catch {} }
  /**
   * The copies, checked against the server's answers theirs, read in the response r. A copy is
   * based on the last of its saves that arrived, else on what came before them. A save arrived when
   * the log has its cid, which holds also where theirs has changed since. The save that was out
   * also counts as arrived when theirs has all of it. A left copy stays left only when the log no
   * longer goes back far enough to tell.
   */
  function settle(copies, theirs, r) {
    return Promise.all(copies.map(async (c) => {
      if (!(c.sent || c.leave) || c.version === r.headers.get('etag')) return c;
      let ops = [], known = false;
      try {
        const l = await fetch(BASE + '/log/' + DATA.doc + '?after=' + c.seq + '&log=' + encodeURIComponent(c.logId));
        // One that landed after theirs was read is not in it.
        if (fromHome(l)) { const j = await l.json(); known = !j.reset && !j.more; ops = (j.ops || []).filter((o) => o.seq <= Number(r.headers.get('parley-seq'))); }
      } catch {}
      const logged = (cid) => !!cid && ops.some((o) => o.cid === cid);
      const left = c.left && !known;
      if (logged(c.leave)) return { ...c, left, base: c.answers };
      let arrived = logged(c.cid);
      if (c.sent && !arrived) try { arrived = sameContent(mergeAnswers(adopt(cloneJson(c.base)), adopt(cloneJson(c.sent)), theirs), theirs, false); } catch {}
      return { ...c, left, base: arrived ? c.sent : c.base };
    }));
  }
  /**
   * Whether folder, as a response or an event names it, is the one this page is from. When another
   * folder's server has taken the port, this page's own server is away. A server that names none is
   * an older one.
   */
  function atHome(folder) {
    if (!DATA.served || !folder || folder === DATA.served) return true;
    setAway(true);
    return false;
  }
  /** Names this page's folder on a write, so that a server of another folder refuses it. */
  const homeHeader = () => (DATA.served ? { 'parley-folder': DATA.served } : {});
  /** A usable answer from the server that drew this page, not from one of another folder on its port. */
  const fromHome = (r) => r.ok && (!DATA.served || r.headers.get('parley-folder') === DATA.served);
  /** The server answered for this document: what it says of itself, the document's files and the agent. */
  function greet(r) {
    met = hosted = true; folder = r.headers.get('parley-folder'); fileName = header(r, 'parley-file') || fileName;
    streamDown(false); setListening(r.headers.get('parley-listening') === '1'); setOutdated(r.headers.get('parley-old') === '1');
  }
  /**
   * What was given on the page before it showed the stored answers, laid over them. The page had no
   * ticks to show yet, so a missing option or note is no edit: only what was added is.
   */
  function overStored(start, theirs) {
    const base = cloneJson(start), mine = cloneJson(answers);
    base.choices = dict(base.choices); mine.choices = dict(mine.choices);
    for (const [q, m] of Object.entries(mine.choices)) {
      const t = own(theirs.choices, q);
      if (!t || own(base.choices, q) || m.reopened) continue;
      const x = { ...t, at: m.at, tab: m.tab }, text = m.ask || m.note;
      if (m.selected.length) { x.selected = (QBY[q] || {}).kind === 'multi' ? [...new Set([...t.selected, ...m.selected])] : m.selected; delete x.ask; }
      if (text && m.ask && !x.selected.length) { x.ask = text; delete x.note; } else if (text) { x.note = text; delete x.ask; }
      if (m.selected.length || !t.selected.length) { x.hash = m.hash; x.revision = m.revision; }
      if (x.ask !== t.ask || x.note !== t.note || !sameJson(x.selected, t.selected)) delete x.sent;
      base.choices[q] = t; mine.choices[q] = x;
    }
    return mergeAnswers(base, mine, theirs);
  }
  async function load() {
    // A static copy carries the answers it was downloaded with; a server's copy replaces them.
    if (DATA.seed) try { answers = adopt(cloneJson(DATA.seed)); } catch {}
    const start = cloneJson(answers);
    let found = null, typed = false;
    if (!DATA.static) try {
      const r = await fetch(BASE + '/a/' + DATA.doc, { headers: { accept: 'application/json' } });
      // An answers file that does not parse, or that a save would be refused for, is still the
      // server's: keep the answers in this browser and retry until it is repaired.
      if (fromHome(r)) {
        folder = r.headers.get('parley-folder');
        // Nothing is pushed before greet: what is typed until then goes over the server's answers, and is saved below.
        try {
          const theirs = adopt(await readAnswers(r)), ours = ourCopies();
          const copies = await settle(ours.copies, theirs, r);
          typed = !sameContent(answers, start);
          answers = typed ? overStored(start, theirs) : theirs;
          took(r, cloneJson(theirs)); server = !broken; found = { copies, keys: ours.keys };
        } catch {}
        greet(r);
        if (!server) retryLater();
      }
    } catch {}
    // A server drew this page but does not answer now: it is offline, not static, and keeps trying.
    if (!hosted && DATA.served && location.protocol !== 'file:') { hosted = true; folder = DATA.served; setAway(true); retryLater(); }
    body.classList.toggle('static', !hosted); placeExport();
    const { copies, keys } = found || ourCopies();
    if (server) { replay(copies); forgetRead(keys); }
    else if (serverVersion) {
      // The server gave its answers but refuses a save until the file is repaired. They stay the
      // base, so that only edits go over the repair. A copy that cannot be laid over them, or
      // whose save may have arrived, stays.
      let dropped = false, all = true;
      for (const c of copies) try { if (c.left && c.version !== serverVersion) all = false; else if (!lay(c)) dropped = true; } catch { all = false; }
      if (dropped) notice('Did not send some ' + KEPT + ': those answers have changed since');
      if (all && (!copies.length || keepLocal())) forgetRead(keys);
    } else {
      // No server copy to check them against: this page's answers are the copies, newest last.
      // One left while the server was up most likely landed, and may be behind the server: the first read decides.
      for (const c of copies) if (!(c.left && hosted)) try { answers = mergeAnswers(adopt(cloneJson(c.base)), adopt(c.answers), answers); } catch {}
      // The server's answers were not read: the copies stay, and the first read checks them (sendAnswers).
      if (hosted) serverCopy = adopt(cloneJson(answers));
      else {
        serverCopy = adopt(cloneJson(copies.length ? copies[copies.length - 1].base : start));
        if (!copies.length || keepLocal()) forgetRead(keys);
      }
    }
    setPersist(server);
    if (typed) save();
    if (hosted) listen();
  }
  const KEPT = 'edits this browser kept from your last visit';
  /** Lay one copy's edits over answers, where the server has not changed them since. False when some were dropped. */
  function lay(c) {
    const base = adopt(cloneJson(c.base)), mine = adopt(cloneJson(c.answers));
    const next = mergeAnswers(base, unmoved(base, mine, c.blind ? movedAfter(mine, base, answers) : answers), answers);
    const all = sameContent(next, mergeAnswers(base, mine, answers), false);
    answers = next;
    return all;
  }
  /**
   * Lay the edits other page loads kept over the server's answers and save. An edit is sent only
   * where the server's answer, comment or field still has the content the copy was based on; one
   * the server has since changed is dropped. A copy left while the server was up is used only
   * when the server's answers are still the version it was based on: otherwise its keepalive save
   * landed, or something newer did. The notice says whether edits were sent, dropped, or both.
   * store saves the result; a push that is under way passes its own. page is what was typed on
   * this page before it reached the server, as a blind copy: checked like the others, after them.
   */
  function replay(copies, store = save, page = null) {
    const before = answers;
    let dropped = false;
    for (const c of copies) {
      try {
        if (c.left && c.version !== serverVersion) continue;
        if (!lay(c)) dropped = true;
      } catch {}
    }
    const sent = !sameContent(answers, before, false);
    const typed = !page || lay(page);
    if (sameContent(answers, before)) answers = before; else store();
    if (sent) notice('Sent ' + KEPT + (dropped ? ', except where the answer has changed since' : ''));
    else if (dropped) notice('Did not send ' + KEPT + ': those answers have changed since');
    if (!typed) notice('Did not send some of what you typed while the server was away: those answers have changed since');
  }
  // What the reviewer gave, without what the server stamps: times, the tab, history, revision, who.
  // A thread is its message ids. Two answers or comments with the same content are the same.
  const STAMPS = new Set(['at', 'updated', 'tab', 'history', 'revision', 'replies', 'who']);
  const FLAGS = new Set(['sent', 'finished', 'reopened', 'roundStartedAt', 'agentReadAt']);
  const field = (k, v) => (FLAGS.has(k) ? !!v : v);
  function itemContent(x, thread = true) {
    if (!x || typeof x !== 'object') return x;
    const out = {}; for (const [k, v] of Object.entries(x)) if (!STAMPS.has(k)) out[k] = field(k, v);
    if (thread) out.replies = (x.replies || []).map((m) => m.id);
    return out;
  }
  // A new message does not move an item: threads merge by id, so it never conflicts with an edit.
  const sameItem = (x, y) => sameJson(itemContent(x, false), itemContent(y, false));
  /** Same content, seen marks (of questions and of replies) included unless withSeen is false. */
  function sameContent(x, y, withSeen = true) {
    const whole = (a) => { const out = {}; for (const [k, v] of Object.entries(a)) if (k !== 'updated' && (withSeen || (k !== 'seen' && k !== 'seenReplies'))) out[k] = k === 'choices' ? Object.fromEntries(Object.entries(v).map(([q, c]) => [q, itemContent(c)])) : k === 'comments' ? v.map((c) => itemContent(c)) : field(k, v); return out; };
    return sameJson(whole(x), whole(y));
  }
  // The verdict moves as one: a new round elsewhere since base resets all of it.
  const VERDICT = ['verdict', 'finished', 'summary', 'blocking', 'roundStartedAt'];
  /**
   * theirs, as a blind copy is checked against it: base, but for each answer, comment, verdict and
   * checklist state given after mine was (or, where mine has no time, after its last edit), and
   * without what theirs no longer has. What the server had before then was no change. The times
   * of mine are this device's and those of theirs the server's: clocks that differ can decide wrong.
   */
  function movedAfter(m, b, t) {
    const when = (x) => Date.parse(x && typeof x === 'object' ? x.at : x);
    const out = cloneJson(b), newer = (x, y) => when(x) > (when(y) || when(m.updated));
    out.choices = dict(out.choices); out.checks = dict(out.checks);
    for (const q of Object.keys(out.choices)) if (!Object.hasOwn(t.choices, q)) delete out.choices[q];
    for (const [q, c] of Object.entries(t.choices)) if (newer(c, own(m.choices, q))) out.choices[q] = c;
    for (const [id, c] of Object.entries(t.checks || {})) if (newer(c, own(m.checks, id))) out.checks[id] = c;
    const late = new Map(t.comments.filter((c) => newer(c)).map((c) => [c.id, c])), there = new Set(t.comments.map((c) => c.id));
    out.comments = [...out.comments.filter((c) => there.has(c.id) && !late.has(c.id)), ...late.values()];
    if (newer(t.finished, m.finished) || newer(t.roundStartedAt, m.finished)) for (const k of VERDICT) if (own(t, k) === undefined) delete out[k]; else out[k] = t[k];
    return out;
  }
  /**
   * mine, with each edit reset to base where theirs changed since base. Messages mine added stay,
   * merged by id, except on an answer or comment base did not have: that is dropped whole.
   */
  function unmoved(b, m, t) {
    const out = cloneJson(m); out.choices = dict(out.choices);
    const reset = (bi, mi, ti) => { if (!bi) return undefined; const x = cloneJson(bi); if (ti && mi && mi.replies) x.replies = mi.replies; return x; };
    // roundStartedAt is a time, compared raw; the booleans are compared as set or unset.
    const verdictMoved = VERDICT.some((k) => (k === 'roundStartedAt' ? !sameJson(own(t, k), own(b, k)) : !sameJson(field(k, own(t, k)), field(k, own(b, k)))));
    for (const k of new Set([...Object.keys(m), ...Object.keys(b), ...VERDICT])) {
      // Seen-reply marks are only added, so this page's never need a reset.
      if (k === 'choices' || k === 'comments' || k === 'seen' || k === 'seenReplies' || k === 'checks' || k === 'updated') continue;
      if (VERDICT.includes(k) ? !verdictMoved : sameJson(field(k, own(t, k)), field(k, own(b, k)))) continue;
      if (own(b, k) === undefined) delete out[k]; else out[k] = cloneJson(b[k]);
    }
    for (const q of new Set([...Object.keys(m.choices), ...Object.keys(b.choices)])) {
      if (sameItem(own(t.choices, q), own(b.choices, q))) continue;
      const x = reset(own(b.choices, q), own(m.choices, q), own(t.choices, q));
      if (x) out.choices[q] = x; else delete out.choices[q];
    }
    const byId = (list) => new Map(list.map((c) => [c.id, c]));
    const bc = byId(b.comments), mc = byId(m.comments), tc = byId(t.comments);
    const moved = (id) => !sameItem(tc.get(id), bc.get(id));
    out.comments = [...m.comments.map((c) => (moved(c.id) ? reset(bc.get(c.id), c, tc.get(c.id)) : c)), ...b.comments.filter((c) => !mc.has(c.id) && moved(c.id))].filter(Boolean);
    const seen = dict(m.seen);
    for (const q of new Set([...Object.keys(m.seen || {}), ...Object.keys(b.seen || {})])) if (own(t.seen, q) !== own(b.seen, q)) { if (own(b.seen, q) === undefined) delete seen[q]; else seen[q] = b.seen[q]; }
    if (m.seen || b.seen) out.seen = seen;
    // A checklist state another writer set since base resets this copy's state of that item.
    const checks = dict(m.checks);
    for (const id of new Set([...Object.keys(m.checks || {}), ...Object.keys(b.checks || {})])) if (!sameJson(own(t.checks, id), own(b.checks, id))) { if (own(b.checks, id) === undefined) delete checks[id]; else checks[id] = b.checks[id]; }
    if (m.checks || b.checks) out.checks = checks;
    return out;
  }
  // ---- a broken answers file: the server refuses every save until it is fixed. broken is its
  // reason (what is wrong with the file), fileName the file to fix, both from the server.
  let broken = null, fileName = DATA.doc + '.answers.json';
  const BROKEN = 'the answers file is broken: ';
  const header = (r, k) => { try { return decodeURIComponent(r.headers.get(k) || ''); } catch { return ''; } };
  /** The answers in a response from GET /a; sets broken when the server says a save would be refused, or the text is not JSON. */
  async function readAnswers(r) {
    const why = header(r, 'parley-broken');
    broken = why.startsWith(BROKEN) ? why.slice(BROKEN.length) : null;
    try { return await r.json(); } catch (e) { broken = 'it is not JSON'; throw e; }
  }
  /** The persistence pill. kept: the browser took the copy; when it did not, the edit is in this page only. */
  function setPersist(on, kept = true) {
    server = on;
    if (on) broken = null;
    const pill = $('#persist');
    pill.textContent = on ? 'saved to server' : broken ? (kept ? 'Saved in this browser only. ' : 'Not saved. ') + 'The answers file ' + fileName + ' is broken: ' + broken + '. Fix it and the page saves again.' : kept ? 'saved in this browser' : 'not saved';
    pill.title = 'Where answers are saved: ' + pill.textContent;
    pill.classList.toggle('local', !on && kept);
    pill.classList.toggle('lost', !on && !kept);
    pill.classList.toggle('broken', !on && !!broken);
  }
  /** The browser refused the copy while the server cannot take the answers. */
  function notKept() {
    if (!$('#persist').classList.contains('lost')) notice('Not saved: the server is away and this browser has no room for the copy');
    setPersist(false, false);
  }
  // ---- one writer: the server stores every save. A save names the version of the answers it is
  // based on (the ETag of serverCopy); a stale one is refused with the current answers, which the
  // page merges its edits into and sends again, so another tab's answers and the agent's replies
  // are never written over.
  let serverCopy = null, serverVersion = null;
  const cloneJson = (v) => JSON.parse(JSON.stringify(v));
  // heard: an answers event came since the last read, so a keepalive save based on it may be refused.
  let heard = false;
  // seq, logId: the position in the document's change log the copy is at, and the log's id.
  let seq = -1, logId = '';
  function took(r, copy) { serverCopy = copy; serverVersion = r.headers.get('etag'); heard = false; seq = Number(r.headers.get('parley-seq')); logId = r.headers.get('parley-log'); }
  // Lay the log's answers ops over a copy of the server's answers (lib/answers-op.ts).
  function applyOps(base, ops) {
    let a = dict(cloneJson(base));
    for (const { lane, op } of ops) {
      if (lane !== 'ans') continue;
      if (op.full) { a = dict(op.full); continue; }
      for (const [k, v] of Object.entries(op.s || {})) if (v === null) delete a[k]; else a[k] = v;
      for (const [f, m] of Object.entries(op.m || {})) {
        if (f === 'comments') {
          const old = a.comments || [], have = new Set(old.map((c) => c.id));
          a.comments = [...old.map((c) => (own(m, c.id) === undefined ? c : own(m, c.id))), ...Object.entries(m).filter((e) => !have.has(e[0])).map((e) => e[1])].filter(Boolean);
        } else {
          const t = dict(a[f]);
          for (const [k, v] of Object.entries(m)) if (v === null) delete t[k]; else t[k] = v;
          a[f] = t;
        }
      }
    }
    return adopt(a);
  }
  // Key order does not make two values differ.
  const canonJson = (v) => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((f) => [f, x[f]])) : x);
  const sameJson = (a, b) => canonJson(a) === canonJson(b);
  // What this page changed since base, laid over theirs: each answer, comment, seen mark and other
  // field on its own, and within an answer or comment each field on its own, so the later save
  // wins on one field (the server keeps another tab's replaced answer in history). A thread is
  // theirs plus the reviewer messages this page added, matched by id. The rest is theirs.
  // mergeAnswers returns adopted answers. Every lookup is an own-key read and every map a dict(): a key such as constructor or
  // __proto__ is a question or field id like any other.
  const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined);
  function mergeAnswers(base, mine, theirs) {
    base = base || {};
    const out = dict(cloneJson(theirs));
    for (const k of new Set([...Object.keys(mine), ...Object.keys(base)])) {
      if (k === 'choices' || k === 'comments' || k === 'seen' || k === 'seenReplies' || k === 'checks' || sameJson(own(mine, k), own(base, k))) continue;
      if (own(mine, k) === undefined) delete out[k]; else out[k] = cloneJson(mine[k]);
    }
    const seenMarks = dict(theirs.seen);
    for (const [q, h] of Object.entries(mine.seen || {})) if (!sameJson(h, own(base.seen, q))) seenMarks[q] = h;
    if (Object.keys(seenMarks).length) out.seen = seenMarks;
    // A reply seen in either copy stays seen.
    const replyMarks = dict(theirs.seenReplies);
    for (const [id, at] of Object.entries(mine.seenReplies || {})) if (!Object.hasOwn(replyMarks, id)) replyMarks[id] = at;
    if (Object.keys(replyMarks).length) out.seenReplies = replyMarks;
    // A checklist state this page set goes over theirs; two readers setting one item is last writer wins.
    const checks = dict(theirs.checks);
    for (const [id, c] of Object.entries(mine.checks || {})) if (!sameJson(c, own(base.checks, id))) checks[id] = c;
    if (Object.keys(checks).length) out.checks = checks;
    const choices = dict();
    for (const q of new Set([...Object.keys(theirs.choices || {}), ...Object.keys(mine.choices || {})])) {
      const c = mergeItem(own(base.choices, q), own(mine.choices, q), own(theirs.choices, q));
      if (c) choices[q] = c;
    }
    out.choices = choices;
    const byId = (list) => new Map((list || []).map((c) => [c.id, c]));
    const bc = byId(base.comments), mc = byId(mine.comments), tc = byId(theirs.comments);
    out.comments = [...(theirs.comments || []).map((t) => mergeItem(bc.get(t.id), mc.get(t.id), t)), ...(mine.comments || []).filter((m) => !tc.has(m.id)).map((m) => mergeItem(bc.get(m.id), m, undefined))].filter(Boolean);
    return adopt(cloneJson(out));
  }
  /** One answer or comment: base, mine and theirs, any of them absent. */
  function mergeItem(b, m, t) {
    if (sameJson(m, b)) return t;
    const ids = (x) => new Set(((x && x.replies) || []).map((r) => r.id));
    // Removed here, but its thread got messages this page never showed (an agent reply): keep it,
    // so the reply is not lost unread. The reviewer can remove it again once they have seen it.
    if (!m && t) { const had = ids(b); if ((t.replies || []).some((r) => !had.has(r.id))) return t; }
    // Removed here, or edited here and removed elsewhere: this page's version.
    if (!m || !t) return m;
    const out = dict(t);
    let edited = false;
    for (const f of new Set([...Object.keys(m), ...Object.keys(b || {})])) {
      if (f === 'replies' || f === 'tab' || f === 'who' || sameJson(own(m, f), own(b, f))) continue;
      edited = true;
      if (own(m, f) === undefined) delete out[f]; else out[f] = m[f];
    }
    // An answer this page edited is this tab's, even when the tab is the one base had: the server
    // then keeps the other tab's answer it replaces in history.
    if (edited && m.tab !== undefined) out.tab = m.tab;
    // Matched by id, not by count: a save whose answer was lost and is sent again adds nothing twice.
    const have = ids(t);
    const thread = [...(t.replies || []), ...(m.replies || []).filter((r) => r.from === 'reviewer' && !have.has(r.id))];
    if (thread.length) out.replies = thread; else delete out.replies;
    return out;
  }
  // PUT the page's answers with If-Match. A 409 brings back the current answers; the page merges
  // its edits into them and sends again at once. A 409 does not touch the backoff or the status
  // line; a ninth one in a row fails the save like an error, and retryLater takes over.
  // The push in flight, so a document update waits for it rather than cancelling it. Pushes run
  // one after another, each based on the version the one before it got back.
  let pushing = null;
  function push() {
    const p = (pushing ? pushing.then(() => {}, () => {}) : Promise.resolve()).then(sendAnswers);
    pushing = p;
    p.finally(() => { if (pushing === p) pushing = null; });
    return p;
  }
  let saveCid = '', cidBody = null;
  // The first send of a page that loaded while the server was away: the kept copies, what the page
  // showed and what was typed on it, and what they came to over the server's answers (laid).
  let first = null;
  /** Lay the first send over the server's answers; edits made since the last time stay over it. */
  function layFirst(theirs) {
    const since = answers;
    answers = adopt(cloneJson(theirs)); replay(first.copies, () => {}, first.page);
    const laid = cloneJson(answers);
    if (first.laid) answers = mergeAnswers(first.laid, since, answers);
    first.laid = laid;
  }
  async function sendAnswers() {
    dirty = false;
    $('#persist').dataset.started = String(++started);
    try {
      // Never read from the server (loaded while it was down): read it first, to have a version. A page with nothing of its own but seen marks then writes nothing.
      let send = true;
      if (!serverVersion) {
        const g = await fetch(BASE + '/a/' + DATA.doc, { headers: { accept: 'application/json' } });
        if (!fromHome(g)) throw new Error(String(g.status));
        if (!met) greet(g);
        const theirs = adopt(await readAnswers(g)), { copies: found, keys } = ourCopies();
        const copies = await settle(found, theirs, g);
        // The copies in this browser first, as a load does, then what was edited on this page.
        const page = { base: serverCopy, answers: cloneJson(answers), blind: true };
        took(g, theirs);
        // Whether a left copy still counts is decided here, by the version it was based on; a later write does not change it.
        first = { copies: copies.filter((c) => !c.left || c.version === serverVersion).map((c) => ({ ...c, left: false })), page };
        layFirst(theirs);
        taken = keys;
        send = !!broken || !sameContent(answers, theirs, false);
      }
      for (let tries = 0; send; tries++) {
        savedAt = Date.now();
        const sent = inFlight = cloneJson(withHeld(answers));
        const body = JSON.stringify(sent);
        // keepalive lets the PUT outlive a navigation. Browsers share a 64 KB keepalive quota across
        // requests in flight and refuse one over it, so keepalive is used only for a body under 32 KB
        // in bytes, and a refused one is sent again without it.
        // The same content keeps its cid until the server answers, so a save sent again after a lost reply is stored once.
        if (cidBody !== body) { cidBody = body; saveCid = rid(); }
        const put = (keepalive) => fetch(BASE + '/a/' + DATA.doc, { method: 'PUT', headers: { 'content-type': 'application/json', 'if-match': serverVersion, 'parley-cid': saveCid, ...homeHeader(), ...(window.parleyWhoHeader ? window.parleyWhoHeader() : {}) }, body, keepalive });
        const small = new Blob([body]).size < 32768;
        const r = small ? await put(true).catch(() => put(false)) : await put(false);
        savedAt = Date.now(); inFlight = null; cidBody = null;
        if (!atHome(r.headers.get('parley-folder'))) throw new Error('another folder');
        // Written since this page last read: merge into the current answers and send again, unless
        // that leaves nothing of this page's to send. The re-read then shows them.
        if (r.status === 409 && tries < 8) {
          const theirs = adopt(await r.json());
          if (first) { took(r, theirs); layFirst(theirs); } else { answers = mergeAnswers(serverCopy, answers, theirs); took(r, theirs); }
          if (!sameContent(withHeld(answers), theirs)) continue;
          clearTimeout(rereadTimer); rereadTimer = setTimeout(reread, 1500);
          break;
        }
        if (!r.ok) {
          // The server's reason, when it is the answers file that stops the save.
          const why = r.status === 500 ? await r.text().catch(() => '') : '';
          broken = why.startsWith(BROKEN) ? why.slice(BROKEN.length) : null;
          if (broken) fileName = header(r, 'parley-file') || fileName;
          throw new Error(String(r.status));
        }
        // Edits made while the save was out stay; the rest is the stored copy, with the server's stamps.
        const stored = adopt(await r.json()); answers = mergeAnswers(sent, answers, stored); took(r, stored);
        break;
      }
      // Everything kept in this browser is on the server now.
      dropLocal(); forgetTaken(); first = null;
      if (!server) setPersist(true);
      // A save got through before a pending retry for a failed save: catch up now. While the
      // document is broken (the line shows) saves keep the backoff, or it would reset on every save.
      if ($('#stale').hidden) {
        retryDelay = RETRY_BASE;
        if (retryTimer) { clearTimeout(retryTimer); retryTimer = 0; catchUp(); }
      }
      countPush();
      return true;
    } catch {
      inFlight = null;
      // A page that has not read the server's answers, with nothing of its own to keep, keeps nothing.
      const idle = !serverVersion && serverCopy && sameContent(answers, serverCopy, false);
      if (idle) dropLocal();
      const held = idle || keepLocal();
      // This page's copy holds the older ones now, and what was edited over them.
      if (held && serverVersion) forgetTaken();
      if (held) setPersist(false); else notKept();
      // Retry without waiting for the reviewer to type or the stream to drop again.
      retryLater();
      countPush();
      return false;
    }
  }
  // Pushes the page has started and finished handling, for tests that wait on them rather than on wall time.
  let started = 0, pushes = 0;
  const countPush = () => { $('#persist').dataset.pushes = String(++pushes); };
  // Events fired while the page could not reach the server are lost, so catch up: push answers
  // edited meanwhile, then refresh the document (a no-op when the served version is the same) and
  // re-read the answers. A failed push, or a catch-up the server answers with an error, schedules
  // a retry (retryLater); each retry that fails doubles the delay, up to 30s, and a push or a
  // catch-up that gets through resets it.
  const RETRY_BASE = 2000, RETRY_MAX = 30000;
  let retryTimer = 0, retryDelay = RETRY_BASE;
  /** Catch up after the current delay, then double it for the next failure. No-op while one is pending. */
  function retryLater() {
    if (retryTimer) return;
    retryTimer = setTimeout(catchUp, retryDelay);
    retryDelay = Math.min(retryDelay * 2, RETRY_MAX);
  }
  async function catchUp() {
    clearTimeout(retryTimer); retryTimer = 0;
    if (!server) {
      clearTimeout(timer);
      // A failed push has scheduled the next try.
      if (!(await push())) return;
    }
    // Only the log's delta is fetched while the document is as served: a doc op in it, or a reset, refreshes the document.
    if ($('#stale').hidden && (await reread()) === false) retryDelay = RETRY_BASE; else refreshDoc(true);
  }
  // A rewritten document. A save still in its debounce, or one the server has not taken, is sent
  // first, stamped with the revision it was given at; if that fails the page stays, and the retry
  // catches up once it gets through. The served page is then swapped in place (swapDoc) unless its
  // version is the current one, and a line says what the update changed. A document the server
  // cannot render keeps the page (the 5xx below); a changed shell or an error reloads instead.
  // Rewrites close together run in turn; a queued run is a catch-up only if every request was one.
  // A failed run drops a queued catch-up, which the retry covers, but not a queued doc event.
  let refreshing = null, refreshAgain = false, againCatchUp = false;
  function refreshDoc(catchingUp = false) {
    if (refreshing) { againCatchUp = refreshAgain ? againCatchUp && catchingUp : catchingUp; refreshAgain = true; return refreshing; }
    refreshing = (async () => {
      let c = catchingUp;
      do {
        refreshAgain = false; const ok = await refreshOnce(c); c = againCatchUp;
        if (!ok && !(refreshAgain && !c)) break;
      } while (refreshAgain);
    })().finally(() => { refreshing = null; });
    return refreshing;
  }
  async function refreshOnce(catchingUp) {
    // A save the server refuses keeps the page as it is, but the page still says when the document
    // cannot be loaded: a save fails while the server cannot read the document.
    const flushed = !(hosted && (pushing || dirty || !server)) || (await flushSave());
    // Unreachable: the stream drops too, and its reconnect catches up.
    let r; try { r = await fetch(BASE + '/d/' + DATA.doc, { cache: 'no-store' }); } catch { return false; }
    // Another folder's document is not this page's: keep the page until its own server is back.
    if (!atHome(r.headers.get('parley-folder'))) return false;
    // A document the server cannot render answers 500: one the agent is half-way through writing,
    // one left not JSON, or one that broke while the page was away. Keep the page and its unsent
    // text: re-read the answers, say the page is behind, and try again later; the next doc event
    // or retry that renders swaps it in. A 404 (the document was deleted) reloads: there is
    // nothing left to swap in or save to.
    if (r.status >= 500) {
      setStale(true);
      reread(); retryLater();
      return false;
    }
    if (!flushed) return false;
    try {
      if (!r.ok || !swapDoc(new DOMParser().parseFromString(await r.text(), 'text/html'))) { fullReload(); return false; }
    } catch (e) { console.error(e); fullReload(); return false; }
    setStale(false);
    if (catchingUp) retryDelay = RETRY_BASE;
    reread();
    return true;
  }
  function fullReload() {
    try { sessionStorage.setItem('parley:scroll:' + DATA.doc, JSON.stringify({ ...scrollState(), seen: [...seen.keys()] })); } catch {}
    location.reload();
  }
  // ---- live updates: the server announces file changes; a rewritten document is swapped into
  // the page, rewritten answers are re-read unless this page just wrote them. Browsers open six
  // connections per host, so the tabs of one browser share one stream: the tab holding the lock
  // opens it and passes each event to the others. A hidden tab holds none and catches up when shown.
  // Two servers mounted on one origin are two streams, so the lock and the channel name the base.
  const STREAM = 'parley:events' + BASE;
  let peers = null, stream = null, streamTimer = 0, streamDelay = RETRY_BASE, lockWait = null, release = null;
  function listen() {
    try { if (navigator.locks) peers = new BroadcastChannel(STREAM); } catch {}
    if (peers) peers.onmessage = (e) => { if (e.data === 'away') streamDown(true); else onEvent(e.data); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') stopStream(); else { startStream(); catchUp(); } });
    addEventListener('pageshow', (e) => { if (e.persisted) { startStream(); catchUp(); } });
    if (document.visibilityState !== 'hidden') startStream();
  }
  // Every event names the server's folder. The tabs that share a stream can be of two folders, so each checks for itself.
  function onEvent(msg) {
    if (!msg || !atHome(msg.folder)) return;
    // The stream opened after a gap, so events may have been missed.
    if (msg.kind === 'open') { streamDown(false); if (document.visibilityState !== 'hidden') catchUp(); return; }
    if (msg.kind === 'listeners' && Array.isArray(msg.on)) { if (!met) return; setListening(msg.on.includes(DATA.doc)); setOutdated(!!msg.old); return; }
    if (msg.id !== DATA.doc) return;
    if (msg.kind === 'doc') {
      readerSwap = false; refreshDoc();
    } else if (msg.kind === 'answers') {
      heard = true;
      // This page's own write is already in its copy.
      if (msg.seq <= seq && msg.log === logId) return;
      // Inside 1.5s of this page's own write the change is likely its echo; re-read once the
      // window passes instead of dropping it, or an agent reply landing then would never show.
      const wait = 1500 - (Date.now() - savedAt);
      clearTimeout(rereadTimer); rereadTimer = setTimeout(reread, Math.max(0, wait));
    }
  }
  /** Open the stream, or wait for the tab that has it to let go. Every open catches up once it connects. */
  function startStream() {
    if (stream || streamTimer || lockWait || release) return;
    if (!peers) { openStream(); return; }
    const wait = lockWait = new AbortController();
    const lead = () => new Promise((done) => { lockWait = null; release = done; openStream(); });
    let queued = false;
    // Hidden again before the lock answered (lockWait reset): let the lock go unused.
    navigator.locks.request(STREAM, { ifAvailable: true }, (lock) => { if (!lock) queued = true; else if (lockWait === wait) return lead(); })
      .then(() => { if (queued && lockWait === wait) return navigator.locks.request(STREAM, { signal: wait.signal }, () => lead()); })
      .catch(() => {});
  }
  function stopStream() {
    clearTimeout(streamTimer); streamTimer = 0;
    if (lockWait) { lockWait.abort(); lockWait = null; }
    if (stream) { stream.close(); stream = null; }
    if (release) { release(); release = null; }
  }
  function openStream() {
    let es; try { es = new EventSource(BASE + '/events'); } catch { return; }
    stream = es;
    // The page was read before the stream connected, so the first open is behind too: an event in that gap is lost.
    let dropped = true;
    const hear = (msg) => { if (peers) peers.postMessage(msg); onEvent(msg); };
    es.onmessage = (e) => {
      let msg; try { msg = JSON.parse(e.data); } catch { return; }
      // The first event after a gap tells whose server this is: catch up, here and in the other tabs.
      if (dropped) { dropped = false; hear({ kind: 'open', folder: msg.folder }); }
      hear(msg);
    };
    // EventSource reconnects by itself after a dropped connection, but stops for good after a
    // response that is not a stream (a 503 from a restarting server): reopen it with the backoff.
    es.onerror = () => {
      dropped = true;
      if (stream === es) { streamDown(true); if (peers) peers.postMessage('away'); }
      if (es.readyState !== EventSource.CLOSED || stream !== es) return;
      stream = null;
      streamTimer = setTimeout(() => { streamTimer = 0; openStream(); }, streamDelay);
      streamDelay = Math.min(streamDelay * 2, RETRY_MAX);
    };
    // The server sends an event as soon as the stream opens; onmessage catches up on it.
    es.onopen = () => { streamDelay = RETRY_BASE; };
  }
  /**
   * Leaving the page: an edit still in the save delay is sent now, with keepalive so the request
   * outlives the page, and kept in this browser for the next load in case the server refuses it.
   * The next load asks the log whether that save arrived. When the log cannot tell, a copy that is
   * left is used only if the server's answers are still the version it was based on. It is left when the server is up and not known to be away, no push is out and no answers event
   * came since the last read. Otherwise the keepalive may be refused, and the next load sends what
   * the server lacks.
   */
  addEventListener('pagehide', () => {
    stopStream(); letGo();
    if (!dirty && !pushing) return;
    clearTimeout(timer);
    const leave = rid();
    keepLocal(server && !away && !pushing && !heard, leave);
    if (!hosted || !serverVersion) return;
    const body = JSON.stringify(answers);
    if (new Blob([body]).size < 32768) fetch(BASE + '/a/' + DATA.doc, { method: 'PUT', headers: { 'content-type': 'application/json', 'if-match': serverVersion, 'parley-cid': leave, ...homeHeader(), ...(window.parleyWhoHeader ? window.parleyWhoHeader() : {}) }, body, keepalive: true }).catch(() => {});
  });
  let rereadTimer;
  async function reread() {
    if (Date.now() - savedAt < 1500) { rereadTimer = setTimeout(reread, 1500 - (Date.now() - savedAt)); return; }
    const before = savedAt;
    try {
      // Answers not yet on the server would be overwritten by its copy.
      if (!server) return;
      const r = await fetch(BASE + '/log/' + DATA.doc + '?after=' + seq + '&log=' + encodeURIComponent(logId)); if (!atHome(r.headers.get('parley-folder')) || !r.ok) return;
      const j = await r.json();
      const next = j.reset ? adopt(j.state) : applyOps(serverCopy, j.ops);
      // A change made while the fetch was out is newer than what came back; wait for its save.
      if (savedAt !== before || !server) { rereadTimer = setTimeout(reread, 1500); return; }
      const docChanged = j.reset || j.ops.some((o) => o.lane === 'doc');
      // A checklist state another reader set shows in the page the server renders (lib/checks.ts).
      const checksMoved = !sameJson(serverCopy && serverCopy.checks, next.checks);
      // Edits not yet saved stay over what came back.
      answers = mergeAnswers(serverCopy, answers, next); took(r, next); keepPlace(() => { hydrateChoices(); renderComments(); keepToggles(); });
      if (checksMoved && !docChanged) { readerSwap = true; refreshDoc(); }
      if (j.more) rereadTimer = setTimeout(reread, 0);
      return docChanged;
    } catch {}
  }
  // Where the reviewer is: the scroll positions, whether the conversation is open, and on which tab.
  function scrollState() { return { right: right.scrollTop, top: left.scrollTop, cv: cvKeep(), open: body.classList.contains('right-open'), tab, thread: right.dataset.thread, list: listAt }; }
  function applyScroll(s) { setTab(s.tab || 'threads'); closeThread(); if (s.thread && openThread(s.thread, false)) { listAt = s.list; setTab(s.tab); } openRight(!!s.open); right.scrollTop = s.right; left.scrollTop = s.top; cvRestore(s.cv); }
  function restoreScroll() {
    try {
      const s = JSON.parse(sessionStorage.getItem('parley:scroll:' + DATA.doc) || 'null');
      sessionStorage.removeItem('parley:scroll:' + DATA.doc);
      if (s) { applyScroll(s); return true; }
    } catch {}
    return false;
  }
  let timer;
  function save() {
    dirty = true;
    answers.updated = new Date().toISOString();
    savedAt = Date.now();
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (hosted) push(); else if (!keepLocal()) notKept();
    }, 150);
  }
  /**
   * Send the answers now, without the debounce, after any push already in flight. True once the
   * server has them; false when the push failed (push() keeps them in this browser and retries) or
   * all of it took over 2s (a late success catches up). Concurrent callers share one flush.
   */
  let dirty = false;
  let flushing = null;
  function flushSave() {
    if (!flushing) {
      clearTimeout(timer);
      const work = (async () => {
        if (pushing) await pushing;
        return dirty || !server ? push() : true;
      })();
      flushing = Promise.race([work, new Promise((r) => setTimeout(() => r(null), 2000))])
        .then((ok) => { if (ok === null) { work.then((done) => { if (done) catchUp(); }); return false; } return ok; })
        .finally(() => { flushing = null; });
    }
    return flushing;
  }

`

/** swapDoc: a rewritten document swapped into the open page. */
export const SWAP_JS = `\
  // ---- in-place update: each data-live region is replaced by the served page's, keeping what the
  // reviewer has in hand: scroll (anchored to what was at the top of each pane), the selected node,
  // unsent text, focus and caret, open comment forms and disclosures. False when the two pages
  // differ outside those regions, which only a reload applies.
  let swapping = false;
  // readerSwap: the page is fetched again for a checklist state a reader set, not an agent's edit.
  let readerSwap = false;
  function swapDoc(next) {
    const el = next.getElementById('parley-data'); if (!el) return false;
    const nd = JSON.parse(el.textContent);
    if (nd.doc === DATA.doc && nd.version === DATA.version) return true;
    if (nd.doc !== DATA.doc || !nd.shell || nd.shell !== DATA.shell) return false;
    const olds = $$('[data-live]'); const news = new Map([...next.querySelectorAll('[data-live]')].map((e) => [e.dataset.live, e]));
    if (olds.length !== news.size || olds.some((e) => !news.has(e.dataset.live))) return false;
    // The callout gives its detail back to the page being replaced, and opens again on the new one.
    const popId = pop && pop.id, inPop = pop && pop.el.contains(document.activeElement); closePop(true);
    const ui = captureUi();
    // A focused item is replaced by the swap; its new copy takes the focus.
    const focusedItem = document.activeElement && document.activeElement.closest('#left [data-node]');
    const focusedRow = document.activeElement && document.activeElement.closest('.thread-open');
    if (!readerSwap) showChanges(DATA, nd);
    readerSwap = false;
    DATA = readData(nd); ORDER = DATA.nav.map((e) => e.id); QBY = dict(Object.fromEntries(DATA.questions.map((q) => [q.id, q])));
    document.getElementById('parley-data').textContent = el.textContent;
    document.title = next.title;
    swapping = true; const cvWas = cvKeep();
    try { for (const e of olds) e.innerHTML = news.get(e.dataset.live).innerHTML; } finally { swapping = false; }
    cvBack(cvWas);
    hideAnno();
    resolveWikilinks(document); if (editorSel) applyEditor(); addExpand(); initSteps(); initFindings(); localTimes(); itemKeys(); initPops(); checkChips(); keepToggles();
    if (fitter) fitter.disconnect();
    $$('.stage-fit').forEach((s) => { fit(s); if (fitter) fitter.observe(s); });
    seenTimers.forEach(clearTimeout); seenTimers.clear();
    if (seenIo) { seenIo.disconnect(); $$('article.question').forEach((q) => seenIo.observe(q)); }
    restoreUi(ui);
    const popped = popId && popAt(popId); if (popped) { openPop(popped); if (inPop) enterPop(); } else closePop();
    if (focusedRow) { const li = threadRow(focusedRow.dataset.openThread); focusBack(li && $('.thread-open', li), $('#tab-threads')); }
    if (focusedItem && !focusedItem.isConnected) { const c = itemControl(focusedItem.dataset.node); if (c) c.focus({ preventScroll: true }); }
    renderIntro();
    if (!sheet.hidden) renderSheet();
    dropDetachedFrames(); probe();
    return true;
  }
  /** Which field this is, stable across a swap: the thread, section or question it belongs to. */
  function fieldKey(f) {
    const rf = f.closest('.reply-form'); if (rf) return 'r:' + (rf.dataset.replyComment || '') + ':' + (rf.dataset.replyAsk || '');
    if (f.dataset.questionNote) return 'n:' + f.dataset.questionNote;
    if (f.dataset.question) return 'o:' + f.dataset.question + ':' + f.value;
    return f.id ? '#' + f.id : null;
  }
  const liveFields = () => $$('[data-live] textarea, [data-live] input');
  const isText = (f) => f.tagName === 'TEXTAREA' || !/^(radio|checkbox)$/.test(f.type);
  /** A disclosure's key: the nearest ancestor with an id, its class, and its place among its kind there. */
  /** A folding row of the contents: its group's first item and how deep the group sits. */
  function foldKey(b) { const g = b.closest('.nav-group'); let d = 0; for (let x = g; x; x = x.parentElement.closest('.nav-group')) d++; const i = $('.nav-item[data-node]', g); return (i ? i.dataset.node : '') + '|' + d; }
  // An item's fold has its own id; another disclosure is named by its place.
  function detailsKey(d) { if (d.id) return '#' + d.id; const host = d.parentElement.closest('[id]'); return (host ? host.id : '') + '|' + d.className + '|' + (host ? $$('details', host).filter((x) => x.className === d.className).indexOf(d) : 0); }
  /**
   * What to hold still in a pane, and how far below its top edge it starts: the field being typed
   * in when it is in view, else the innermost element crossing the top edge. When that element
   * only wraps the first element below the edge (the edge sits in a gap), the one below, whose
   * top moves with the content above it, is held instead.
   */
  function anchorOf(pane) {
    const box = pane.getBoundingClientRect(); const top = box.top; let best = null, below = null;
    const a = document.activeElement;
    if (a && pane.contains(a) && a.matches('textarea, input') && fieldKey(a)) {
      const r = a.getBoundingClientRect();
      if (r.height && r.bottom > top && r.top < box.bottom) return { key: fieldKey(a), off: r.top - top };
    }
    const attrs = ['data-node', 'data-block', 'data-comments', 'data-comment'];
    for (const e of $$('[id], ' + attrs.map((a) => '[' + a + ']').join(', '), pane)) {
      const at = attrs.find((a) => e.hasAttribute(a));
      const sel = e.id ? '#' + CSS.escape(e.id) : '[' + at + '="' + CSS.escape(e.getAttribute(at)) + '"]';
      const r = e.getBoundingClientRect();
      if (!r.height || $(sel, pane) !== e) continue;
      if (r.top <= top + 4 && r.bottom > top && (!best || r.top >= best.at)) best = { sel, at: r.top, e };
      else if (r.top > top + 4 && r.top < box.bottom && (!below || r.top < below.at)) below = { sel, at: r.top, e };
    }
    if (best && below && best.e.contains(below.e)) best = below;
    return best && { sel: best.sel, off: best.at - top };
  }
  const fieldsByKey = () => { const m = new Map(); liveFields().forEach((f) => { const k = fieldKey(f); if (k && !m.has(k)) m.set(k, f); }); return m; };
  /** Each scrolling pane's offset and anchor, to hand to restorePanes after the content changes. */
  // A canvas keeps its own place (cvKeep, cvBack): each card keeps its column and the card in view stays where it was.
  const capturePanes = () => [cvOn() ? null : left, right, $('#nav'), $('#qpane'), $('#docpane')].filter(Boolean).map((p) => ({ p, top: p.scrollTop, anchor: anchorOf(p) }));
  /** Put each pane back so its anchor sits where it did. */
  function restorePanes(panes, fields) {
    for (const { p, top, anchor } of panes) {
      // A write, even of the same value, would end a smooth scroll still running.
      if (p.scrollTop !== top) p.scrollTop = top;
      const e = anchor && (anchor.key ? fields.get(anchor.key) : $(anchor.sel, p));
      const d = e ? e.getBoundingClientRect().top - p.getBoundingClientRect().top - anchor.off : 0;
      if (Math.abs(d) >= 0.5) p.scrollTop += d;
    }
  }
  /**
   * Run a change that adds or resizes content and keep what the reader is looking at where it
   * was, in every pane. Used for the answers re-read, when the agent's comment or reply arrives.
   * Safari has no scroll anchoring.
   */
  function keepPlace(change) {
    const panes = capturePanes();
    change();
    restorePanes(panes, fieldsByKey());
  }
  function captureUi() {
    const panes = capturePanes();
    const values = new Map(); liveFields().forEach((f) => { const k = fieldKey(f); if (k && isText(f) && f.value && !k.startsWith('n:')) values.set(k, f.value); });
    const open = new Map($$('[data-live] details').map((d) => [detailsKey(d), d.open]));
    const a = document.activeElement; const inLive = a && a.closest && a.closest('[data-live]');
    // The focused field's raw value: a question note's saved copy is trimmed, which would drop a
    // trailing space and join the next word typed to the last.
    const focus = inLive && a.matches('textarea, input') ? { key: fieldKey(a), value: isText(a) ? a.value : null, start: isText(a) ? a.selectionStart : null, end: isText(a) ? a.selectionEnd : null } : null;
    // What each comment and reply draft was on, named from the old page, for a draft whose place the rewrite removes.
    const labels = new Map(); values.forEach((_, k) => { const l = draftLabel(k); if (l) labels.set(k, l); });
    // Folds a selection opened, so the next selection still closes them.
    const auto = $$('#left .more[data-auto]').map((d) => d.id);
    const folded = new Set($$('#nav [aria-expanded="false"]').map(foldKey));
    return { panes, y: window.scrollY, values, open, auto, folded, focus, labels };
  }
  /** A reply draft's place: its id, and in words the comment's section, or the question. */
  function draftLabel(k) {
    const at = (id) => ({ id, text: '“' + (DATA.nodeTitles[id] || id) + '”' });
    if (!k.startsWith('r:')) return null;
    const [cid, ask] = k.slice(2).split(':');
    const c = cid && answers.comments.find((x) => x.id === cid);
    if (c) return at(DATA.sectionOf[c.node] || c.node);
    if (!ask) return null;
    const p = QBY[ask] ? QBY[ask].prompt : ask;
    return { id: ask, text: 'the question “' + cut(p, 60) + '”' };
  }
  /**
   * Reply drafts whose thread or question the rewrite removed, and an open comment box whose item
   * it removed: each joins the message box of the whole document's conversation under the name of
   * its old place, unsent, and a notice says so.
   */
  function rehome(ui, fields) {
    // Blank text is not a draft: a comment box will not send it.
    const lost = [...ui.values].filter(([k, v]) => ui.labels.has(k) && !fields.has(k) && v.trim());
    const on = composer.dataset.on; const f = $('textarea', composer);
    // The comment box was on a removed section, open or closed with words kept by Esc.
    if (on && !DATA.sectionOf[on]) {
      if (f.value.trim()) { lost.push(['c:' + on, f.value]); ui.labels.set('c:' + on, { id: on, text: '“' + ($('#composer-on').textContent || on) + '”' }); }
      closeComposer();
    }
    // The item it was on is gone, and the section is not. Or the item stays, and the words of an open form are gone from it.
    const gone = (d) => d.sec && !(DATA.sectionOf[d.sec] && DATA.sectionOf[d.node]);
    const move = (d, text) => { lost.push(['c:' + d.key, text]); ui.labels.set('c:' + d.key, { id: d.node, text: '“' + d.name + '”' }); };
    if (formFor && !composer.hidden) { if (gone(formFor) || (formFor.sec && formFor.found && !resolveQuote(composeOn).length)) widenForm(); }
    else if (formFor && gone(formFor)) { if (f.value.trim()) move(formFor, f.value); f.value = ''; }
    kept.forEach((d, k) => { if (gone(d)) { move(d, d.text); kept.delete(k); } });
    if (!lost.length) return null;
    // Two places with the same name are told apart by id.
    const ids = new Map(); lost.forEach(([k]) => { const l = ui.labels.get(k); ids.set(l.text, (ids.get(l.text) || new Set()).add(l.id)); });
    const name = (k) => { const l = ui.labels.get(k); return ids.get(l.text).size > 1 ? l.text + ' (' + l.id + ')' : l.text; };
    const keep = chatIn.value;
    // Typing there already: the caret stays where it was.
    const caret = keep && document.activeElement === chatIn ? [chatIn.selectionStart, chatIn.selectionEnd] : null;
    openChat();
    chatIn.value = [keep, ...lost.map(([k, v]) => 'On ' + name(k) + ':\\n' + v)].filter(Boolean).join('\\n\\n'); fitChat(); chatEnd();
    if (caret) chatIn.setSelectionRange(caret[0], caret[1]);
    const where = [...new Set(lost.map(([k]) => name(k)))].join(', ');
    notice('The rewrite removed ' + where + '. Your unsent text moved to the message about the whole document.');
    return chatIn;
  }
  function restoreUi(ui) {
    $$('[data-live] details').forEach((d) => { const k = detailsKey(d); if (ui.open.has(k)) d.open = ui.open.get(k); });
    ui.auto.forEach((id) => { const d = document.getElementById(id); if (d) d.dataset.auto = ''; });
    $$('#nav [aria-expanded]').forEach((b) => { if (ui.folded.has(foldKey(b))) b.setAttribute('aria-expanded', 'false'); });
    hydrateChoices(); renderComments(); watchMarks();
    const fields = fieldsByKey();
    ui.values.forEach((v, k) => { const f = fields.get(k); if (!f) return; f.value = v; if (f.closest('.reply-form')) { f.style.height = 'auto'; f.style.height = f.scrollHeight + 'px'; } });
    const moved = rehome(ui, fields);
    if (selected && DATA.sectionOf[selected]) select(selected, { from: 'none' }); else selected = null;
    setCurrentQ(currentQ && QBY[currentQ] ? currentQ : null);
    window.scrollTo(0, ui.y);
    restorePanes(ui.panes, fields);
    const f = ui.focus && fields.get(ui.focus.key);
    // The raw value would undo the drafts just moved into this field; its old text is kept first, so the caret holds.
    if (f) { if (ui.focus.value != null && f !== moved) f.value = ui.focus.value; f.focus({ preventScroll: true }); if (ui.focus.start != null) f.setSelectionRange(ui.focus.start, ui.focus.end); }
    // The field being typed in is gone: carry on in the draft it moved to, caret at the end.
    else if (ui.focus && moved && ui.values.has(ui.focus.key)) { moved.focus({ preventScroll: true }); moved.setSelectionRange(moved.value.length, moved.value.length); }
  }
`
