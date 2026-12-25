/**
 * `finding` blocks on the page. The server draws every finding and the filter chips hidden; this
 * unhides the chips and hides the findings that miss the chosen severity, status and area. One
 * chip per group at a time; a click on the pressed chip clears it. A block that holds the summary
 * bar hides only its finding, so the bar stays. Selecting a node inside a hidden finding, or jumping
 * to words quoted in one, clears the filters first. After a live update a choice with no chip is dropped.
 */
export const FINDINGS_JS = `\
  // ---- findings: filter chips hide the findings that miss them; the choice survives a swap
  const findF = dict();
  function findShow() {
    $$('#left .finding').forEach((f) => {
      const hide = ['sev', 'status', 'area'].some((k) => findF[k] && f.dataset[k] !== findF[k]);
      const host = f.closest('.block');
      f.classList.toggle('fhide', hide && host.querySelector('.finds-bar') !== null);
      if (!host.querySelector('.finds-bar')) host.classList.toggle('fhide', hide);
    });
    $$('#left .find-chip').forEach((c) => c.setAttribute('aria-pressed', findF[c.dataset.k] === c.dataset.v ? 'true' : 'false'));
  }
  // After a swap the chips may be gone or different: a choice with no chip to clear it is dropped.
  function initFindings() {
    $$('#left .finds-chips[hidden]').forEach((e) => { e.hidden = false; });
    const bar = $('#left .finds-bar');
    for (const k in findF) if (!bar || !findF[k] || !$('#left .find-chip[data-k="' + k + '"][data-v="' + CSS.escape(findF[k]) + '"]')) findF[k] = '';
    findShow();
  }
  revealers.push((el) => { if (!el.closest('.fhide')) return; for (const k in findF) findF[k] = ''; findShow(); });
  document.addEventListener('click', (e) => {
    const c = e.target.closest('.find-chip'); if (!c) return;
    findF[c.dataset.k] = findF[c.dataset.k] === c.dataset.v ? '' : c.dataset.v; findShow();
  });
  initFindings();
`
