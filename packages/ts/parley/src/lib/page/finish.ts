/** Finishing a review: the threads still waiting, the verdict sheet and the chip after. */

/** The status island: how many threads wait for a reply. Question progress is the question bar's. */
export const REVIEW_PROGRESS_HTML = `<span id="review-progress" class="progress" hidden></span>`

/** The status island's actions: Finish review, and the verdict chip after. */
export const REVIEW_STATE_HTML = `<div class="review-state"><button id="finish" type="button" class="primary finish-btn">Finish review</button><span id="verdict-note" class="verdict-note" hidden>Review finished. Edits are kept for the next round.</span><span id="verdict-chip" class="verdict-chip" hidden><span class="vc-label"></span><button type="button" id="change-verdict" class="link">Change verdict</button></span></div>`

/** The verdict sheet. */
export const FINISH_SHEET_HTML = `<div id="finish-sheet" class="sheet" hidden><div class="sheet-body" role="dialog" aria-modal="true" aria-labelledby="finish-title">
  <h3 id="finish-title">Finish review</h3>
  <p class="sheet-lead"><span id="finish-how">The verdict goes to the agent with everything you have answered and sent.</span> <b>Request changes</b>: revise and come back. <b>Approve</b>: build it.</p>
  <div id="finish-blocking" class="finish-warn" role="alert" hidden></div>
  <h4 id="finish-open-head"></h4><ul id="finish-open" class="finish-open"></ul>
  <label class="finish-label" for="finish-summary">Note with your verdict</label>
  <textarea id="finish-summary" rows="3" placeholder="Optional"></textarea>
  <p id="finish-why" class="sheet-lead" hidden></p>
  <div class="form-row"><button type="button" id="finish-cancel" class="quiet">Cancel</button><span class="spacer"></span><button type="button" id="finish-changes" class="quiet">Request changes</button><button type="button" id="finish-approve" class="primary" aria-describedby="finish-why">Approve</button></div>
</div></div>`

/** Waiting threads, the sheet and the verdict chip. */
export const FINISH_CSS = `\
/* finishing a review: one sheet to give the verdict, a chip after */
.review-state { display: inline-flex; align-items: center; gap: 10px; }
.verdict-note { font-size: 11.5px; color: var(--muted); white-space: nowrap; }
@media (max-width: 860px) { .verdict-note { display: none; } }
.progress { font-size: 12px; color: var(--muted); white-space: nowrap; }
.finish-btn { padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; white-space: nowrap; }
.verdict-chip { display: inline-flex; align-items: center; gap: 8px; padding: 3px 5px 3px 11px; border-radius: 999px; font-size: 12.5px; font-weight: 600; white-space: nowrap; }
.verdict-chip.v-ok { background: var(--ok-soft); color: var(--ok-text); }
.verdict-chip.v-warn { background: var(--warn-soft); color: var(--warn-text); }
.verdict-chip .link { border: 0; background: var(--pane); color: var(--fg); font: 500 11.5px var(--sans); padding: 3px 9px; border-radius: 999px; cursor: pointer; }
.sheet { position: fixed; inset: 0; z-index: 60; background: rgba(0,0,0,.35); display: flex; align-items: center; justify-content: center; padding: 24px; }
.sheet-body { width: 480px; max-width: 100%; background: var(--pane); border-radius: 12px; box-shadow: var(--shadow); padding: 18px 20px; display: grid; gap: 10px; }
.sheet-body h3 { font-size: 16px; }
.sheet-lead { margin: 0; color: var(--muted); font-size: 13px; }
.sheet-body h4 { margin-top: 4px; }
.finish-open { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; font-size: 13px; }
.finish-open:empty { display: none; }
.finish-open li.q::before { content: ''; display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--danger); margin-right: 8px; vertical-align: 1px; }
.finish-open li.q.out-of-date::before { background: var(--warn); }
.finish-open .why { color: var(--warn-text); font-size: 12px; margin-left: 6px; }
.finish-warn { padding: 8px 12px; border: 1px solid var(--danger); border-left-width: 4px; border-radius: var(--radius-sm); background: var(--danger-soft); font-size: 13px; }
.finish-warn ul { margin: 4px 0 0; padding-left: 18px; }
.finish-label { font-size: 12px; font-weight: 600; color: var(--muted); margin-bottom: -6px; }
.finish-open li a, .finish-warn li a { color: var(--fg); } .finish-open li a:hover, .finish-warn li a:hover { color: var(--accent); }
.sheet-body .form-row .spacer { flex: 1; }
.sheet-body button:disabled { opacity: .5; cursor: not-allowed; }
`

/** Open items, the sheet and the verdict. */
export const FINISH_JS = `\
  // ---- finishing: the verdict is given once, at the end of a round, with the answers in hand
  /** What is left: open questions, out-of-date answers, threads waiting on the agent, and drafts. */
  function openItems() {
    const outOfDate = DATA.questions.filter((q) => isOutOfDate(q.id));
    const questions = DATA.questions.filter((q) => !isAnswered(q.id) && !isOutOfDate(q.id));
    const awaiting = answers.comments.filter((c) => c.sent && threadState(c).awaiting).length + DATA.questions.filter((q) => hasMessage(q.id) && answers.choices[q.id].sent && threadState(answers.choices[q.id]).awaiting).length;
    const u = unsent();
    return { questions, outOfDate, awaiting, unsent: u.comments.length + u.choices.length };
  }
  /** The blocking questions with no current answer: the sheet's warning and the verdict's stored list. */
  function openBlockingQuestions() { return DATA.questions.filter((q) => q.priority === 'blocking' && !isAnswered(q.id)); }
  function renderReviewState() {
    const btn = $('#finish'); if (!btn) return;
    const o = openItems();
    // An approval given while a question was open (one was reopened under it) falls back to reviewing.
    // An out-of-date answer does not: the agent edited the question after the verdict.
    // Shown only: opening a page is not a reviewer action, so nothing is saved here. The next save
    // (the reviewer's next action) carries the fallback.
    if (answers.verdict === 'approved' && o.questions.length) { answers.verdict = 'reviewing'; delete answers.finished; delete answers.blocking; notice(o.questions.length + ' question' + (o.questions.length === 1 ? '' : 's') + ' reopened; back to reviewing'); }
    const finished = answers.verdict !== 'reviewing' && answers.finished;
    const prog = $('#review-progress'); prog.textContent = o.awaiting ? o.awaiting + ' waiting for a reply' : ''; prog.hidden = !o.awaiting || !!finished;
    btn.hidden = !!finished; $('#verdict-note').hidden = !finished;
    // The foot of the Questions tab: what is left before finishing.
    const left = [o.questions.length ? o.questions.length + ' open' : '', o.outOfDate.length ? o.outOfDate.length + ' out of date' : '', o.unsent ? o.unsent + (o.unsent === 1 ? ' draft' : ' drafts') : '', o.awaiting ? o.awaiting + ' waiting for a reply' : ''].filter(Boolean);
    $('#q-finish-text').textContent = finished ? verdictWord() : left.length ? left.join(' · ') : 'Nothing left open';
    const fb = $('[data-finish]'); fb.textContent = finished ? 'Change verdict' : 'Finish review'; fb.classList.toggle('primary', !finished); fb.classList.toggle('quiet', !!finished);
    const chip = $('#verdict-chip'); chip.hidden = !finished;
    if (finished) { chip.className = 'verdict-chip ' + (answers.verdict === 'approved' ? 'v-ok' : 'v-warn'); $('.vc-label', chip).textContent = verdictWord(); chip.title = 'Finished ' + clock(answers.finished) + (answers.summary ? '\\n' + answers.summary : '') + '\\n' + $('#verdict-note').textContent; }
  }
  /** The verdict in words; '' while the review is open. */
  function verdictWord() { return !answers.finished || answers.verdict === 'reviewing' ? '' : answers.verdict === 'approved' ? 'Approved' : 'Changes requested'; }
  const sheet = $('#finish-sheet');
  /** The sheet's list of open items and the Approve state; rerun when a revision lands while it is open. */
  function renderSheet() {
    const o = openItems(); const rows = [];
    const row = (q, cls, why) => '<li class="' + cls + '"><a href="#" data-go-question="' + esc(q.id) + '">' + esc(q.prompt.length > 90 ? q.prompt.slice(0, 87) + '…' : q.prompt) + '</a>' + why + '</li>';
    const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
    // A blocking question with no current answer is named in the warning, all of them, and not again below.
    const blocking = (q) => q.priority === 'blocking';
    const bl = openBlockingQuestions();
    const warn = $('#finish-blocking'); warn.hidden = !bl.length;
    warn.innerHTML = bl.length ? '<b>' + plural(bl.length, 'blocking question has', 'blocking questions have') + ' no current answer.</b> The agent cannot go on without ' + (bl.length === 1 ? 'it' : 'them') + '. You can still request changes.<ul>' + bl.map((q) => row(q, '', isOutOfDate(q.id) ? '<span class="why">out of date</span>' : '')).join('') + '</ul>' : '';
    const qs = o.questions.filter((q) => !blocking(q)); const ood = o.outOfDate.filter((q) => !blocking(q));
    for (const q of qs.slice(0, 6)) rows.push(row(q, 'q', ''));
    if (qs.length > 6) rows.push('<li class="q">… and ' + (qs.length - 6) + ' more</li>');
    for (const q of ood.slice(0, 6)) rows.push(row(q, 'q out-of-date', '<span class="why">out of date</span>'));
    if (ood.length > 6) rows.push('<li class="q out-of-date">… and ' + (ood.length - 6) + ' more out of date</li>');
    if (o.awaiting) rows.push('<li>' + o.awaiting + ' thread' + (o.awaiting === 1 ? '' : 's') + ' waiting for a reply</li>');
    if (o.unsent) rows.push('<li>' + o.unsent + ' draft' + (o.unsent === 1 ? '' : 's') + '; finishing sends ' + (o.unsent === 1 ? 'it' : 'them') + '</li>');
    const head = [o.questions.length ? plural(o.questions.length, 'question', 'questions') + ' still open' : '', o.outOfDate.length ? plural(o.outOfDate.length, 'answer needs', 'answers need') + ' a look' : ''].filter(Boolean).join(' · ');
    $('#finish-open-head').textContent = head || (DATA.questions.length ? 'Every question is answered' : rows.length ? 'Still open' : '');
    $('#finish-open').innerHTML = rows.join('');
    const blocked = o.questions.length + o.outOfDate.length;
    const approve = $('#finish-approve'); approve.disabled = blocked > 0;
    const why = $('#finish-why'); why.hidden = !blocked; why.textContent = o.questions.length ? 'Answer every question to approve.' : blocked ? 'Answer again or keep each out-of-date answer to approve.' : '';
  }
  function openSheet() {
    renderSheet();
    // A static page has no server: the answers reach the agent as a file. While the server is away they wait in this browser.
    $('#finish-how').textContent = !hosted ? 'Download your answers and give the file to the agent.' : away ? 'The server is away: the verdict is kept in this browser and goes to the agent when it is back.' : 'The verdict goes to the agent with everything you have answered and sent.';
    $('#finish-summary').value = answers.summary || '';
    showSheet(sheet); $('#finish-summary').focus();
  }
  function closeSheet() { hideSheet(sheet); }
  function finish(verdict) {
    const u = unsent(); u.comments.forEach((c) => sendComment(c.id)); u.choices.forEach(sendChoice);
    const summary = $('#finish-summary').value.trim(); const now = new Date().toISOString();
    // Answers go with the verdict: each one not sent before is stamped sent now.
    for (const q of DATA.questions) { const a = answers.choices[q.id]; if (hasContent(a) && !a.ask && !a.sent) a.sent = now; }
    answers.verdict = verdict; answers.finished = now; if (summary) answers.summary = summary; else delete answers.summary;
    const bl = openBlockingQuestions().map((q) => q.id);
    if (bl.length) answers.blocking = bl; else delete answers.blocking;
    closeSheet(); renderComments(); DATA.questions.forEach((q) => markAnswered(q.id)); save();
    if (!hosted) { download(); notice('Downloaded ' + exportName() + '. Give the file to the agent.'); return; }
    notice(verdict === 'approved' ? 'Approved. ' + (agentWhen() || 'The agent builds it') : 'Changes requested. ' + (agentWhen() || 'The agent revises and starts a new round'));
  }
  function changeVerdict() { answers.verdict = 'reviewing'; delete answers.finished; delete answers.blocking; save(); renderReviewState(); renderComments(); notice('Verdict cleared'); }
  if ($('#finish')) {
    $('#finish').addEventListener('click', openSheet);
    $('[data-finish]').addEventListener('click', () => (verdictWord() ? changeVerdict() : openSheet()));
    $('#finish-cancel').addEventListener('click', closeSheet);
    $('#finish-changes').addEventListener('click', () => finish('changes-requested'));
    $('#finish-approve').addEventListener('click', () => { if (!$('#finish-approve').disabled) finish('approved'); });
    $('#change-verdict').addEventListener('click', changeVerdict);
    sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
    document.addEventListener('click', (e) => { const g = e.target.closest('[data-go-question]'); if (!g) return; e.preventDefault(); closeSheet(); showQuestion(g.dataset.goQuestion); });
  }
`
