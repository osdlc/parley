/** Export: the answers JSON in a sheet to copy or save, or downloaded at once. The page copies are linked from Settings and the palette. */

/** The sheet. */
export const EXPORT_SHEET_HTML = `<div id="export-sheet" class="sheet" hidden><div class="sheet-body export-body" role="dialog" aria-modal="true" aria-labelledby="export-title">
  <h3 id="export-title">Export</h3>
  <p class="sheet-lead" id="export-note"></p>
  <textarea id="export-text" rows="16" readonly></textarea>
  <div class="form-row"><button type="button" id="export-close" class="quiet">Close</button><span class="spacer"></span><button type="button" id="export-copy" class="quiet">Copy</button><button type="button" id="export-save" class="primary">Download answers</button></div>
</div></div>`

/** The split button and the sheet. */
export const EXPORT_CSS = `\
/* Export: a split button; the sheet shows the JSON */
.split-btn { display: inline-flex; }
.split-btn button:first-child { border-top-right-radius: 0; border-bottom-right-radius: 0; }
.split-btn button:last-child { border-top-left-radius: 0; border-bottom-left-radius: 0; border-left: 0; padding: 5px 8px; }
.export-body { width: 640px; }
.export-body textarea { font: 12px var(--mono); }

`

/** The sheet, Copy and Download. */
export const EXPORT_JS = `\
  // ---- export: the split button's main half opens a sheet with the JSON to copy or save; ↓ downloads at once
  const exportSheet = $('#export-sheet');
  const exportName = () => DATA.doc + '.answers.json';
  /**
   * The answers as a file. A static page has no Send: the file is how everything reaches the
   * agent, so exporting it sends every unsent comment, ask and note, as Finish review does.
   */
  function exportJson() {
    if (!hosted) {
      const u = unsent();
      if (u.comments.length + u.choices.length) { u.comments.forEach((c) => sendComment(c.id)); u.choices.forEach(sendChoice); renderComments(); DATA.questions.forEach((q) => markAnswered(q.id)); save(); }
    }
    return JSON.stringify(answers, null, 2);
  }
  /** Some hosts block downloads; the sheet's text stays the fallback. */
  function download() {
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([exportJson()], { type: 'application/json' })); a.download = exportName(); a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch {}
  }
  $('#export').addEventListener('click', () => {
    $('#export-text').value = exportJson();
    $('#export-note').textContent = 'Copy it, or save it as ' + exportName() + '.';
    exportSheet.hidden = false; $('#export-text').select();
  });
  // Copies of the page come from the server; Settings hides their row on a static page (.if-served).
  $('#dl-html').href = BASE + '/d/' + encodeURIComponent(DATA.doc) + '?download=html';
  $('#dl-md').href = BASE + '/d/' + encodeURIComponent(DATA.doc) + '?download=md';
  $('#export-download').addEventListener('click', download);
  $('#export-save').addEventListener('click', download);
  $('#export-copy').addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText(exportJson()); e.target.textContent = 'Copied'; setTimeout(() => (e.target.textContent = 'Copy'), 1200); } catch { $('#export-text').select(); }
  });
  $('#export-close').addEventListener('click', () => (exportSheet.hidden = true));
  exportSheet.addEventListener('click', (e) => { if (e.target === exportSheet) exportSheet.hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !exportSheet.hidden) exportSheet.hidden = true; });

`
