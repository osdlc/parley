/** Export: the answers JSON in a sheet to copy or save, or downloaded at once. The page copies are linked from Settings and the palette. */

import { ctl } from './icons.ts'
import { sheetHtml } from './sheet.ts'

/** The sheet. */
export const EXPORT_SHEET_HTML = /* @__PURE__ */ sheetHtml({
  id: 'export-sheet',
  name: 'export',
  title: 'Export',
  cls: 'export-body',
  body: '<p class="sheet-lead" id="export-note"></p>\n<textarea id="export-text" rows="16" readonly aria-labelledby="export-title"></textarea>',
  foot: `<span class="spacer"></span><button type="button" id="export-copy" class="quiet" title="Copy the answers">${ctl('copy', 'Copy')}</button><button type="button" id="export-save" class="primary" title="Download answers">${ctl('download', 'Download answers')}</button>`,
})

/** The split button and the sheet. */
export const EXPORT_CSS = `\
/* Export: a split button; the sheet shows the JSON */
.split-btn { display: inline-flex; }
.split-btn button:first-child { border-top-right-radius: 0; border-bottom-right-radius: 0; }
.split-btn button:last-child { border-top-left-radius: 0; border-bottom-left-radius: 0; border-left: 0; }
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
    showSheet(exportSheet, $('#export-text')); $('#export-text').select();
  });
  // Copies of the page come from the server; Settings hides their row on a static page (.if-served).
  $('#dl-html').href = BASE + '/d/' + encodeURIComponent(DATA.doc) + '?download=html';
  $('#dl-md').href = BASE + '/d/' + encodeURIComponent(DATA.doc) + '?download=md';
  $('#export-download').addEventListener('click', download);
  $('#export-save').addEventListener('click', download);
  $('#export-copy').addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText(exportJson()); copied(e.currentTarget || $('#export-copy')); } catch { const t = $('#export-text'); t.select(); t.setSelectionRange(0, t.value.length); }
  });

`
