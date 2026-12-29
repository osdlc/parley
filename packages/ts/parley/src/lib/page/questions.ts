/** Questions: the meter in the status island, the links to the Questions tab, their styles, and answering them. */
import { ctl } from './icons.ts'
import type { DocMeta, Question } from '../doc.ts'
import { escapeHtml, PRIORITY_LABEL } from '../doc.ts'

/** The sending rule, stated once, under the question meter. */
export const SEND_RULE =
  'Comments, replies and asks go to the agent when you send them. Drafts and answers go when you finish.'
/** The same line on a static page, which sends nothing. */
export const STATIC_RULE =
  'Nothing is sent from this page. Export your answers and give the file to the agent.'

/** The sending rule, stated once, at the head of the Questions tab. */
export const SEND_RULE_HTML = `<p class="send-rule"><span class="if-served">${SEND_RULE}</span><span class="if-static">${STATIC_RULE}</span></p>`

/**
 * The progress meter in the status island, the page's only count of answered questions: a tally, then
 * one segment per question, coloured and filled by state, each a link to the question. The page
 * script names each segment and sets its tooltip: the number, the state, then the prompt. A "?"
 * button beside them opens the legend, which also describes the group.
 */
export function renderQuestionBar(questions: NonNullable<DocMeta['questions']>): string {
  if (!questions.length) return ''
  return `<div class="qbar" id="qbar" role="group" aria-label="Questions to answer" aria-describedby="qbar-legend"><div class="qbar-track">${questions
    .map(
      (q, i) =>
        `<a class="qseg${q.priority === 'high' || q.priority === 'blocking' ? ` pri-${q.priority}` : ''}" href="#q-${escapeHtml(q.id)}" data-nav-question="${escapeHtml(q.id)}" title="${escapeHtml(q.prompt)}"><span class="qseg-n">${i + 1}</span><span class="qseg-t">${escapeHtml(q.prompt.replace(/`/g, ''))}</span></a>`,
    )
    .join(
      '',
    )}</div><span class="qbar-tally" id="qbar-tally" title="${QBAR_LEGEND}"></span><button type="button" class="bar-btn qbar-help" id="qbar-help" aria-expanded="false" aria-controls="qbar-legend" title="What the colours mean">${ctl('question', 'Colours')}</button></div>${QBAR_LEGEND_HTML}`
}

/** The meter's states: a swatch class, then its words. The segment names use the same words. */
const QBAR_KEYS: [string, string][] = [
  ['', 'needs your answer'],
  ['asked', 'asked back, or answer out of date (given to an older wording)'],
  ['answered', 'answered, or answered (closed by the agent)'],
  ['changed', 'changed since you last looked'],
  ['pri-blocking', 'tallest bar: blocking, listed first'],
  ['pri-high', 'taller bar: high priority, listed next'],
]
/** What the meter's colours mean: the tally's tooltip. */
export const QBAR_LEGEND =
  'Red outline: needs your answer. Amber half: asked back, or answer out of date. Green: answered, or answered (closed by the agent). Blue ring: changed since you last looked. Tallest bar: blocking, listed first. Taller bar: high priority, listed next. Click a segment to open its question; n and p step through them.'
/** The legend the "?" button opens; the meter group's description. */
const QBAR_LEGEND_HTML = `<div class="qbar-legend" id="qbar-legend" hidden><ul>${QBAR_KEYS.map(([k, t]) => `<li><span class="qkey ${k}"></span>${t}</li>`).join('')}</ul><p>Click a segment to open its question; n and p step through them. On the line at the right edge and in the margin, a ring or a ? is a question, a dash or a bubble is a thread, and blue is a new reply.</p></div>`

/** A link to a question in the Questions tab, where an item or a question block names it. */
export function questionLink(q: Question): string {
  const id = escapeHtml(q.id)
  const pri =
    q.priority === 'high' || q.priority === 'blocking'
      ? `<span class="q-pri ${q.priority}">${PRIORITY_LABEL[q.priority]}</span>`
      : ''
  return `<a class="q-link" href="#q-${id}" data-nav-question="${id}"><span class="dot"></span>${pri}<span class="q-link-t">${escapeHtml(q.prompt.replace(/`/g, ''))}</span><span class="q-link-go">Answer ›</span></a>`
}

/** The question progress meter in the status island. */
export const QBAR_CSS = `\
/* Question meter: one segment per question. Red outline open, amber half asked back or out of date,
   green full answered, so the fill says it without the colour. A segment is a 26 px tall link with
   its bar drawn in ::before, so the current question's ring is not clipped by the track. Many
   segments shrink to 14 px, then the track scrolls, fading at the edge that has more. */
.qbar { flex: 0 1 auto; min-width: 0; overflow: hidden; display: flex; align-items: center; gap: 6px; padding: 1px 12px 1px 4px; border-radius: 999px; background: var(--code-bg); }
.qbar-tally { flex: none; font-size: 13px; color: var(--muted); white-space: nowrap; }
.qbar-tally.done { color: var(--ok-text); }
.qbar-track { --fl: 0px; --fr: 0px; position: relative; flex: 0 1 auto; min-width: 28px; max-width: min(50vw, 960px); display: flex; padding: 0 2px; overflow-x: auto; scrollbar-width: none; mask-image: linear-gradient(90deg, transparent, #000 var(--fl), #000 calc(100% - var(--fr)), transparent); }
.qbar-track.more-l { --fl: 18px; } .qbar-track.more-r { --fr: 18px; }
.qbar-track::-webkit-scrollbar { display: none; }
.qseg { flex: 0 1 auto; width: 24px; min-width: 14px; height: 26px; display: flex; align-items: center; justify-content: center; text-decoration: none; border-radius: 6px; outline-offset: -2px; }
.qseg::before { content: ''; box-sizing: border-box; width: calc(100% - 4px); height: 10px; border-radius: 3px; border: 2px solid var(--danger); background: var(--danger-soft); }
.qseg.asked::before, .qseg.out-of-date::before { border-color: var(--warn); background: linear-gradient(90deg, var(--warn) 50%, transparent 50%); }
.qseg.answered::before { border-color: var(--ok); background: var(--ok); }
.qseg.pri-high::before { height: 16px; }
.qseg.pri-blocking::before { height: 22px; }
.qseg:hover::before { filter: brightness(1.15); }
.qseg.current::before { box-shadow: 0 0 0 2px var(--code-bg), 0 0 0 4px var(--fg); }
.qseg-n, .qseg-t { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.qseg.answered .qseg-n::before { content: '✓ '; }
/* The legend: a ringed ? that opens it under the meter, with a swatch per state. */
.qbar-help { margin-left: -4px; }
.qbar-legend { margin: 8px 0 4px; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--radius); font-size: 13px; color: var(--fg); }
.qbar-legend ul { margin: 0 0 6px; padding: 0; list-style: none; display: grid; gap: 6px; }
.qbar-legend li { display: flex; align-items: center; gap: 8px; }
.qbar-legend p { margin: 0; color: var(--muted); font-size: 12px; }
.qkey { flex: none; box-sizing: border-box; width: 18px; height: 10px; border-radius: 3px; border: 2px solid var(--danger); background: var(--danger-soft); }
.qkey.asked { border-color: var(--warn); background: linear-gradient(90deg, var(--warn) 50%, transparent 50%); }
.qkey.answered { border-color: var(--ok); background: var(--ok); }
.qkey.pri-high { height: 16px; }
.qkey.pri-blocking { height: 22px; }
.qkey.changed { border-color: var(--line-strong); background: none; outline: 2px solid var(--accent); outline-offset: 1px; }
.send-rule { margin: 0 0 10px; font-size: 12px; color: var(--muted); }
`

/** Question cards, their state and history. */
export const QUESTION_CSS = `\
/* Questions: every card in the Questions tab; the reading and the Threads sections link to them */
.qpane .question:last-child { margin-bottom: 0; }
.ask-block { display: grid; gap: 6px; max-width: 72ch; }
.node-questions { display: grid; gap: 6px; margin-top: 10px; }
.q-link { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); background: var(--pane); color: var(--fg); font-size: 13px; }
.q-link:hover { text-decoration: none; border-color: var(--accent); }
.q-link .dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--danger); }
.q-link-t { flex: 1; min-width: 0; }
.q-link-go { flex: none; font-size: 12px; color: var(--accent); }
.q-link.asked .dot, .q-link.out-of-date .dot { background: var(--warn); }
.q-link.answered .dot { background: var(--ok); } .q-link.answered .q-link-t { color: var(--muted); }
.q-finish { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 0 0; margin-top: 8px; border-top: 1px solid var(--line); font-size: 13px; }
.q-finish span { flex: 1; }
.question { padding: 12px 14px; border: 1px solid var(--line); border-radius: var(--radius); margin-bottom: 10px; background: var(--bg); }
.question.answered { border-color: var(--line); }
.question .state { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; color: var(--danger-text); margin-bottom: 4px; }
/* A state's mark has the shape it has on the line: a ring while it needs an answer, filled after. */
.question .state::after { content: ''; order: -1; box-sizing: border-box; width: 8px; height: 8px; border: 1.5px solid currentColor; border-radius: 50%; }
.question:is(.answered, .asked, .closed) .state::after { background: currentColor; }
.question.answered .state { color: var(--ok-text); }
.question.answered .state::before, .question .state::before { content: 'Needs an answer'; }
.question.answered .state::before { content: 'Answered'; }
.question.out-of-date .state { color: var(--warn-text); }
.question.out-of-date .state::before { content: 'Out of date: answer again or keep it'; }
.question .prompt { font-weight: 600; margin-bottom: 8px; }
.question > .show-in { margin: -4px 0 6px -8px; }
.q-on { margin: -4px 0 6px; font-size: 12px; color: var(--muted); }
.opt { display: grid; grid-template-columns: auto 1fr; gap: 8px; align-items: start; padding: 4px 0; font-size: 13px; cursor: pointer; }
.opt input { margin-top: 3px; accent-color: var(--accent); }
.opt-label { display: block; } .opt-detail { display: block; color: var(--muted); font-size: 12px; }
.rec { font-style: normal; font-size: 11px; color: var(--accent); margin-left: 4px; }
.question textarea { margin-top: 6px; }
.question.flash { box-shadow: 0 0 0 3px var(--accent-soft); }

.question.asked .state { color: var(--warn-text); }
.question.closed .state { color: var(--muted); }
.question.closed .state::before { content: 'Closed'; }
.question.closed { background: var(--pane); }
.question.reopened .resolution { opacity: .7; }
.question.reopened .closed-body > summary { display: none; }
.question.wide { max-width: none; }
/* Priority: a blocking or high question carries a word and a mark, so colour is not the only cue; a low one is quieter. */
.q-pri { display: inline-block; font-size: 11px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; padding: 0 7px; line-height: 18px; border-radius: 999px; margin: 0 6px 4px 0; vertical-align: middle; }
.q-pri.high { background: var(--danger-soft); color: var(--danger-text); border: 1px solid var(--danger); }
.q-pri:is(.high, .blocking)::before { content: ''; display: inline-block; width: 7px; height: 7px; margin-right: 4px; background: currentColor; }
.q-pri.high::before { clip-path: polygon(50% 0, 100% 100%, 0 100%); }
.q-pri.blocking { background: var(--danger-text); color: var(--pane); }
.q-pri.low { color: var(--muted); border: 1px dashed var(--line-strong); font-weight: 600; }
.question.pri-low .prompt { font-weight: 500; color: var(--muted); }
.q-link .q-pri { margin: 0; }
/* Answered, the word stays and no longer calls. */
:is(.question, .q-link).answered .q-pri:is(.blocking, .high) { background: none; color: var(--muted); border: 1px solid var(--line-strong); }
.q-group { display: block; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); margin-bottom: 2px; }
.q-flags { display: inline-flex; gap: 6px; flex-wrap: wrap; margin-bottom: 4px; }
.q-flags:empty { display: none; }
.q-pill { font-size: 11px; padding: 1px 8px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); }
.q-pill.out-of-date { background: var(--warn-soft); color: var(--warn-text); }
.resolution { font-size: 13px; padding: 6px 10px; border-left: 3px solid var(--ok); background: var(--ok-soft); border-radius: var(--radius-sm); margin-bottom: 6px; }
.resolution p:last-child { margin-bottom: 0; }
.decided { font-size: 13px; margin: 0 0 6px; }
.closed-body > summary, .q-history > summary { font-size: 12px; color: var(--muted); cursor: pointer; }
.q-history { margin-top: 6px; font-size: 12px; }
.q-history ul { margin: 4px 0 0; color: var(--muted); }
.q-link.changed, .qseg.changed::before { outline: 2px solid var(--accent); outline-offset: 1px; }
`

/** Asking the agent, sending, and the asked state. */
export const ASK_CSS = `\
.question.asked .state::before { content: 'Asked back'; }
.question.asked.replied .state::before { content: 'Agent replied · choose or ask again'; }
.opt.ask { margin-top: 4px; padding-top: 8px; border-top: 1px dashed var(--line); }
.q-foot { display: flex; align-items: center; gap: 8px; margin-top: 6px; min-height: 0; }
.q-foot:empty { display: none; }
.sent-mark { font-size: 12px; color: var(--muted); }
.q-foot .reopen-q, .q-foot .keep-q { margin-left: auto; }
`

/** Hydrating choices, and the rules for answered, closed and reopened. */
export const CHOICES_JS = `\
  // ---- choices
  function hydrateChoices() {
    // A question with no saved answer is cleared: another writer removed it, or the browser kept
    // the form across a reload. A focused note is never rewritten.
    for (const q of DATA.questions) {
      const a = answers.choices[q.id];
      $$('input[data-question="' + CSS.escape(q.id) + '"]').forEach((i) => { i.checked = !!a && (i.value === DATA.ask ? typeof a.ask === 'string' : a.selected.includes(i.value)); });
      const note = $('[data-question-note="' + CSS.escape(q.id) + '"]'); if (note && document.activeElement !== note) note.value = a ? a.ask || a.note || '' : '';
      markAnswered(q.id);
    }
    renderReviewState();
    DATA.questions.forEach((q) => markAnswered(q.id));
  }
  let QBY = dict(Object.fromEntries(DATA.questions.map((q) => [q.id, q])));
  /** Whether the reviewer's reopen still holds: the same rule as reopenHolds in lifecycle.ts. */
  function reopenHolds(a) {
    const r = a && a.reopened; if (!r) return false;
    const reply = (a.replies || []).find((m) => m.from === 'agent' && later(m.at, r.at));
    if (!reply) return true;
    if ((DATA.revision || 1) > (reply.revision || 1)) return false;
    return !!r.closed || !(hasContent(a) && later(a.at, r.at));
  }
  /** Closed by the agent and not reopened since: the same rule as isClosed in lifecycle.ts. */
  function isClosed(qid) { const a = answers.choices[qid]; return (QBY[qid] || {}).status === 'closed' && !(a && a.reopened && a.reopened.closed && reopenHolds(a)); }
  /** An answer given to an earlier wording of the question: the same rule as isOutOfDate in lifecycle.ts. */
  function isOutOfDate(qid) { const a = answers.choices[qid]; const q = QBY[qid] || {}; return !isClosed(qid) && !!a && !a.ask && (a.selected.length > 0 || (!!a.note && q.kind === 'text')) && !!a.hash && a.hash !== q.hash; }
  /**
   * The same rule as isAnswered in lifecycle.ts, which the index uses. A closed question counts:
   * the agent settled it. A pick answers a choice question; words alone answer only a text
   * question. An out-of-date answer does not count.
   */
  function isAnswered(qid) { if (isClosed(qid)) return true; if (isOutOfDate(qid)) return false; const a = answers.choices[qid]; return !!a && !a.ask && (a.selected.length > 0 || (!!a.note && (QBY[qid] || {}).kind === 'text')); }
  /** The counts the page shows: the questions that are the reader's to answer, how many they have, and how many the agent closed. */
  function qCounts() { const mine = DATA.questions.filter((q) => !isClosed(q.id)); return { total: mine.length, done: mine.filter((q) => isAnswered(q.id)).length, closed: DATA.questions.length - mine.length }; }
  function hasContent(a) { return !!a && (a.selected.length > 0 || !!a.note || !!a.ask); }
  /** The answer went to the agent: it was sent, alone or with a verdict. */
  function reachedAgent(a) { return !!a && !!a.sent; }
  function isAsked(qid) { const a = answers.choices[qid]; return !!a && !!a.ask; }
  /**
   * The question carries words for the agent now: an ask, or a note beside the chosen option. Only
   * those are sent. A bare pick and a text answer are answers: they go with Finish review.
   */
  function hasMessage(qid) { const a = answers.choices[qid]; return !!a && !!(a.ask || (a.note && (QBY[qid] || {}).kind !== 'text')); }
`

/** Marking, stepping between, reading and reopening questions. */
export const QUESTIONS_JS = `\
  function markAnswered(qid) {
    const on = isAnswered(qid); const asked = isAsked(qid); const a = answers.choices[qid];
    const art = $('.question[data-question="' + CSS.escape(qid) + '"]');
    art.classList.toggle('answered', on); art.classList.toggle('asked', asked); art.classList.toggle('replied', asked && threadState(a).replied);
    const note = $('[data-question-note="' + CSS.escape(qid) + '"]');
    if (note) note.placeholder = asked ? 'What is missing, or what do you need to know?' : note.dataset.placeholder || note.placeholder;
    if (note && !note.dataset.placeholder) note.dataset.placeholder = note.placeholder;
    const sendBtn = $('[data-send-question="' + CSS.escape(qid) + '"]', art); const mark = $('.sent-mark', art);
    const msg = hasMessage(qid);
    sendBtn.hidden = !(msg && !a.sent); mark.hidden = !(msg && a.sent); const by = a && a.who ? whoText(a.who, '') : ''; mark.textContent = (a && threadState(a).replied ? 'replied' : 'sent') + (by && by !== 'You' ? ' by ' + by : '');
    // The thread opens with the send: Waiting for a reply, then its replies. The ask or note
    // itself stays in the field above, so the thread holds only what came after it. A bare pick
    // asks nothing, so it waits for no reply.
    // A reopen is sent as it is made, so its thread opens with it, as does any earlier thread.
    const th = $('.q-thread', art); const replies = (a && a.replies) || [];
    th.hidden = !((msg && a.sent) || replies.length || reopenHolds(a));
    const root = a && !a.sent && reopenHolds(a) ? Object.assign({}, a, { sent: a.reopened.at }) : a;
    if (!th.hidden) redraw(th, () => { th.innerHTML = repliesHtml('q:' + qid, msg || reopenHolds(a) ? root : Object.assign({}, root, { sent: undefined })) + replyFormHtml('data-reply-ask="' + esc(qid) + '"', a ? ackHtml(a, 'data-ack-ask="' + esc(qid) + '"') : ''); });
    const q = QBY[qid] || {}; const closed = isClosed(qid); const reopened = reopenHolds(a);
    const changed = !closed && !!answers.seen && !!answers.seen[qid] && answers.seen[qid] !== q.hash;
    const outOfDate = isOutOfDate(qid);
    const flags = $('.q-flags', art);
    if (flags) flags.innerHTML = (reopened ? '<span class="q-pill" title="You reopened this question">Reopened</span>' : '') + (changed ? '<span class="q-pill" title="The agent edited this question after you last looked at it">Changed since you last looked</span>' : '') + (outOfDate ? '<span class="q-pill out-of-date" title="Your answer was given to an earlier version of this question">Out of date</span>' : '') + (replies.some((m) => isUnread(m, replies)) ? '<span class="q-pill unread" title="The agent replied and you have not seen it yet">New reply</span>' : '');
    art.classList.toggle('changed', changed); art.classList.toggle('out-of-date', outOfDate);
    // A reopened closed question takes answers again: its form comes out from under the disclosure.
    art.classList.toggle('closed', closed); art.classList.toggle('reopened', reopened);
    if (q.status === 'closed') {
      $$('input[data-question], textarea[data-question-note]', art).forEach((i) => { i.disabled = closed; });
      const body = $('.closed-body', art); if (body && !closed) body.open = true;
      const d = $('[data-decided]', art); if (d && !closed) d.hidden = true;
    }
    // Reopen question only on what reached the agent: a closed question, or an answer sent or given with a verdict.
    const rb = $('[data-reopen-question]', art); if (rb) rb.hidden = !(closed || (on && reachedAgent(a)));
    const kb = $('[data-keep-answer]', art); if (kb) kb.hidden = !outOfDate;
    if (closed) {
      const d = $('[data-decided]', art); const opts = q.options || [];
      const picked = a && a.selected.length ? opts.filter((o) => a.selected.includes(o.id)) : opts.length === 1 ? opts : [];
      if (d) { d.hidden = !picked.length; $('b', d).textContent = picked.map((o) => o.title).join(', '); }
    }
    const hist = $('.q-history', art); const past = (a && a.history) || [];
    if (hist) {
      hist.hidden = !past.length;
      if (past.length) {
        const label = (h) => { const names = (h.selected || []).map((id) => { const o = (q.options || []).find((x) => x.id === id); return o ? o.title : id; }); return [names.join(', '), h.ask ? 'asked: ' + h.ask : h.note].filter(Boolean).join(' · ') || '(empty)'; };
        $('summary', hist).textContent = plural(past.length, 'earlier answer');
        $('ul', hist).innerHTML = past.slice().reverse().map((h) => '<li>' + esc(label(h)) + ' <span class="muted">' + timeText(h.at) + (h.revision ? ' · revision ' + esc(h.revision) : '') + '</span></li>').join('');
      }
    }
    // A question link's name carries its state: the colour and the tick say it only to the eye.
    const stateWord = (outOfDate ? 'answer out of date' : closed ? 'answered (closed by the agent)' : on ? 'answered' : asked ? 'asked back' : 'needs your answer') + (changed ? ', changed since you last looked' : '') + (q.priority === 'blocking' ? ', blocking' : q.priority === 'high' ? ', high priority' : q.priority === 'low' ? ', low priority' : '');
    const qn = DATA.questions.findIndex((x) => x.id === qid) + 1; const prompt = String(q.prompt || '').replace(/\\x60/g, '');
    $$('[data-nav-question="' + CSS.escape(qid) + '"]').forEach((nav) => { nav.setAttribute('aria-label', 'Question ' + qn + ': ' + stateWord + '. ' + prompt); if (nav.classList.contains('qseg')) nav.title = 'Question ' + qn + ': ' + stateWord + '\\n' + prompt; nav.classList.toggle('answered', on); nav.classList.toggle('asked', asked); nav.classList.toggle('changed', changed); nav.classList.toggle('out-of-date', outOfDate); });
    const sb = $('.show-in', art); if (sb) { showsPlace(sb, 'q:' + qid, DATA.nodeTitles[q.about] || DATA.nodeTitles[DATA.qAt[qid]] || prompt); sb.hidden = !placeOf('q', qid); }
    art.setAttribute('aria-label', 'Question ' + qn + ': ' + stateWord);
    updateSendAll();
    // The bar's tally is the one count of answered questions; the Questions tab says how many are open.
    const { done, total, closed: shut } = qCounts();
    const openOf = (p) => DATA.questions.filter((x) => x.priority === p && !isAnswered(x.id)).length;
    const pri = [[openOf('blocking'), ' blocking'], [openOf('high'), ' high priority']].filter((x) => x[0]).map((x) => x.join('')).join(', ');
    const bar = $('#qbar-tally'); if (bar) { bar.textContent = [!total ? '' : done === total ? 'All ' + total + ' answered' : done + ' of ' + total + ' answered', shut ? shut + ' closed' : '', pri ? pri + ' open' : ''].filter(Boolean).join(' · '); bar.classList.toggle('done', done === total); }
    tabCount('questions', !DATA.questions.length ? '' : done === total ? 'done' : (total - done) + ' open');
    fitQbar();
    renderTree(); renderReviewState();
    scheduleUnread();
  }
  // ---- moving between questions: meter segments, the arrows beside them, n / p keys
  let currentQ = null;
  function setCurrentQ(qid) {
    currentQ = qid; $$('.qseg').forEach((x) => x.classList.toggle('current', x.dataset.navQuestion === qid));
    seeCurrentSeg();
  }
  /** A track that scrolls brings the current segment into view. A hidden track cannot scroll, so the status island calls this as it opens. */
  function seeCurrentSeg() {
    const seg = $('.qseg.current'); const t = seg && seg.parentElement;
    if (t && t.scrollWidth > t.clientWidth) {
      if (seg.offsetLeft < t.scrollLeft + 18) t.scrollLeft = seg.offsetLeft - 18;
      else if (seg.offsetLeft + seg.offsetWidth > t.scrollLeft + t.clientWidth - 18) t.scrollLeft = seg.offsetLeft + seg.offsetWidth - t.clientWidth + 18;
    }
    fitQbar();
  }
  // The meter's legend: the ? beside it opens it; Esc, a second press or a click elsewhere closes it.
  function showLegend(on) {
    const b = $('#qbar-help'), l = $('#qbar-legend'); if (!b || !l) return;
    l.hidden = !on; b.setAttribute('aria-expanded', String(on));
  }
  document.addEventListener('click', (e) => { if (e.target.closest('#qbar-help')) showLegend($('#qbar-legend').hidden); else if (!e.target.closest('#qbar-legend')) showLegend(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#qbar-legend') && !$('#qbar-legend').hidden) { showLegend(false); $('#qbar-help').focus(); } });
  /** The meter's track fades at an edge with more segments past it. */
  function fitQbar() {
    const t = $('.qbar-track'); if (!t) return;
    const max = t.scrollWidth - t.clientWidth;
    t.classList.toggle('more-l', max > 1 && t.scrollLeft > 1); t.classList.toggle('more-r', max > 1 && t.scrollLeft < max - 1);
  }
  document.addEventListener('scroll', (e) => { if (e.target.classList && e.target.classList.contains('qbar-track')) fitQbar(); }, true);
  addEventListener('resize', fitQbar);
  function showQuestion(qid) {
    const q = $('#q-' + CSS.escape(qid)); if (!q) return;
    const wasOpen = body.classList.contains('right-open') && tab === 'questions';
    setTab('questions'); openRight(true);
    const pane = $('#qpane');
    const top = q.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - 8;
    pane.scrollTo({ top, behavior: wasOpen && Math.abs(top - pane.scrollTop) < 1500 ? glide() : 'auto' });
    q.classList.add('flash'); setTimeout(() => q.classList.remove('flash'), 900);
    setCurrentQ(qid);
    // Opened to be read: the focus goes to the card, and Tab from there to its first field.
    q.tabIndex = -1; q.focus({ preventScroll: true });
  }
  /** Esc in a question: the focus goes to the Questions tab. True when it was in one. */
  function leaveQuestion() { if (!document.activeElement.closest('#qpane .question')) return false; $('#tab-questions').focus({ preventScroll: true }); return true; }
  function stepQuestion(delta, openOnly) {
    const ids = DATA.questions.map((q) => q.id); if (!ids.length) return;
    const from = ids.indexOf(currentQ);
    for (let k = 1; k <= ids.length; k++) {
      const i = from < 0 ? (delta > 0 ? k - 1 : ids.length - k) : (from + delta * k + ids.length) % ids.length;
      const id = ids[i];
      if (!openOnly || !isAnswered(id)) { showQuestion(id); return; }
    }
    notice('Every question is answered');
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-nav-question]'); if (!a) return;
    e.preventDefault(); showQuestion(a.dataset.navQuestion);
  });
  document.addEventListener('focusin', (e) => { const q = e.target.closest('.question'); if (q) setCurrentQ(q.dataset.question); });
  function readChoice(qid, target) {
    const box = $('[data-question-note="' + CSS.escape(qid) + '"]');
    let note = (box || {}).value || '';
    // Words typed with no option ticked are a question for the agent, not an answer: tick "None
    // of these, or I have a question" so they are sent as an ask instead of saved as a lone note.
    // "None of these" and the options exclude each other, whoever ticked it: ticking an option
    // unticks it, ticking it unticks every option, and clearing the words unticks it. Ticking it
    // by hand with no words stays.
    const askBox = $('input[data-question="' + CSS.escape(qid) + '"][data-ask]');
    if (askBox) {
      const isNote = !!(target && target.dataset.questionNote);
      if (target && target !== askBox && !isNote && target.checked) askBox.checked = false;
      if (target === askBox && askBox.checked) $$('input[data-question="' + CSS.escape(qid) + '"]:checked:not([data-ask])').forEach((i) => { i.checked = false; });
      if (isNote && !note.trim() && askBox.checked) askBox.checked = false;
      const picked = $('input[data-question="' + CSS.escape(qid) + '"]:checked:not([data-ask])');
      if (isNote && note.trim() && !askBox.checked && !picked) askBox.checked = true;
    }
    const checked = $$('input[data-question="' + CSS.escape(qid) + '"]:checked').map((i) => i.value);
    const asking = checked.includes(DATA.ask);
    const selectedOpts = checked.filter((v) => v !== DATA.ask);
    const prev = answers.choices[qid] || {};
    // A sent ask answered by a pick leaves the box and moves into the thread, before the replies
    // it got. Left in the box, it would go to the agent again as a note. Its id comes from its send
    // time, so a second tab or a kept copy that moves it too adds no second copy. An ask sent again
    // as a reply is in the thread already, with the ask's send time.
    let replies = prev.replies;
    if (!asking && selectedOpts.length && prev.ask && prev.sent && target && target !== box && note.trim() === prev.ask) {
      const id = 'ask-' + qid + '-' + prev.sent;
      if (!(replies || []).some((m) => m.id === id || (m.from === 'reviewer' && m.sent === prev.sent))) replies = [{ id, from: 'reviewer', text: prev.ask, at: prev.sent, sent: prev.sent }, ...(replies || [])];
      box.value = ''; note = '';
    }
    // A sent ask or note keeps its sent mark until the reviewer changes what was sent: the ask's
    // words, or the note or the chosen options. A change is a new message to send. The thread
    // always stays, with any reply not yet saved.
    const same = asking ? prev.ask === note.trim() : !prev.ask && (prev.note || '') === note.trim() && String(prev.selected || []) === String(selectedOpts);
    const kept = { replies, ...(same && (asking || note.trim()) ? { sent: prev.sent } : {}) };
    const stamp = { hash: (QBY[qid] || {}).hash, revision: DATA.revision, history: prev.history, reopened: prev.reopened, tab: TAB };
    answers.choices[qid] = asking
      ? { selected: [], ask: note.trim(), at: new Date().toISOString(), ...kept, ...stamp }
      : { selected: selectedOpts, note: note.trim() || undefined, at: new Date().toISOString(), ...kept, ...stamp };
    markSeen(qid); markAnswered(qid); save();
  }
  /**
   * Clear a closed or answered question back to open and tell the agent. The server keeps the
   * cleared answer in history; the thread stays.
   */
  function reopenQuestion(qid) {
    const q = QBY[qid] || {}; const prev = answers.choices[qid] || {}; const now = new Date().toISOString();
    const reopened = Object.assign({ at: now, revision: DATA.revision }, q.status === 'closed' ? { closed: true, resolution: q.resolution } : {});
    answers.choices[qid] = { selected: [], at: now, hash: q.hash, revision: DATA.revision, history: prev.history, replies: prev.replies, reopened, tab: TAB };
    $$('input[data-question="' + CSS.escape(qid) + '"]').forEach((i) => { i.checked = false; delete i.dataset.auto; });
    const note = $('[data-question-note="' + CSS.escape(qid) + '"]'); if (note) note.value = '';
    markSeen(qid); markAnswered(qid); save(); notice('Reopened. ' + (agentWhen() || 'The agent is told'));
  }
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-reopen-question]'); if (b) reopenQuestion(b.dataset.reopenQuestion); });
  /** Keep an out-of-date answer: stamp it with the question's current wording. */
  function keepAnswer(qid) {
    const a = answers.choices[qid]; if (!a) return;
    a.hash = (QBY[qid] || {}).hash; a.revision = DATA.revision;
    markSeen(qid); markAnswered(qid); save(); notice('Kept your answer');
  }
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-keep-answer]'); if (b) keepAnswer(b.dataset.keepAnswer); });
  document.addEventListener('change', (e) => {
    // Removing a focused, edited note fires its change; swapDoc has already kept what it holds.
    if (swapping) return;
    const q = e.target.dataset.question || e.target.dataset.questionNote;
    if (q) readChoice(q, e.target);
  });
  document.addEventListener('input', (e) => { if (e.target.dataset.questionNote) readChoice(e.target.dataset.questionNote, e.target); });
`
