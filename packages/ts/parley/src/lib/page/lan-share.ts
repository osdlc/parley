/**
 * Share: the page on the local network. The button shows only when the server answers
 * GET /lan, so a static page, or one opened from another machine, has none. POST /lan opens a
 * second, token-protected listener on every address (`parley serve`), DELETE closes it, and the
 * sheet shows the link for each of this machine's network addresses with Copy.
 */

/** The corner island's button; hidden until the server answers. */
export const SHARE_BUTTON_HTML = `<button id="share" type="button" class="quiet" hidden title="Share this page on your local network">Share</button>`

/** The sheet. */
export const SHARE_SHEET_HTML = `<div id="share-sheet" class="sheet" hidden><div class="sheet-body share-body" role="dialog" aria-modal="true" aria-labelledby="share-title">
  <h3 id="share-title">Share on your network</h3>
  <p class="sheet-lead" id="share-lead"></p>
  <ul class="share-links" id="share-links"></ul>
  <p class="share-note" id="share-note" hidden><b>Anyone on your network with this link</b> can read this document, comment and answer, and open the files tracked in this repository. Stop sharing makes the link stop working.</p>
  <p class="share-meta" id="share-meta"></p>
  <div class="form-row"><button type="button" id="share-stop" class="quiet" hidden>Stop sharing</button><span class="spacer"></span><button type="button" id="share-close" class="quiet">Close</button><button type="button" id="share-make" class="primary">Share on network</button></div>
</div></div>`

export const SHARE_CSS = `\
/* Share: the network link to copy */
.share-body { width: 560px; }
.share-links { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.share-links:empty { display: none; }
.share-links li { display: flex; gap: 6px; }
.share-links input { flex: 1; min-width: 0; font: 12px var(--mono); padding: 6px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--fg); }
.share-note { margin: 0; font-size: 12px; line-height: 1.45; padding: 8px 10px; border-radius: 6px; background: var(--code-bg); }
.share-meta { margin: 0; font-size: 12px; color: var(--muted); }
.share-meta:empty { display: none; }
#share.on::before { content: ''; display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--ok); margin-right: 6px; vertical-align: 1px; }

`

/** Asking the server, the sheet's two states, Copy, and Stop sharing. */
export const SHARE_JS = `\
  // ---- share: the server opens a second listener on the network, behind a token of its own
  const shareSheet = $('#share-sheet'), shareBtn = $('#share');
  let shareState = {};
  async function shareCall(method) {
    const r = await fetch(BASE + '/lan?doc=' + encodeURIComponent(DATA.doc), method === 'GET' ? {} : { method, headers: { 'content-type': 'application/json' }, body: '{}' });
    if (!r.ok) throw new Error((await r.text().catch(() => '')) || 'the server answered ' + r.status);
    return r.json();
  }
  function renderShare(error) {
    const s = shareState, on = !!s.on, links = s.links || [];
    shareBtn.classList.toggle('on', on);
    $('#share-make').hidden = on; $('#share-stop').hidden = !on || !!s.fixed; $('#share-note').hidden = !on;
    $('#share-lead').textContent = on
      ? 'Send this link to someone on the same network. Their comments and answers come back to this folder while parley serve runs.'
      : 'Make a link that people on your local network (the same Wi-Fi or office network) can open in a browser to read and answer this document.';
    const list = $('#share-links'); list.textContent = '';
    if (on) for (const link of links) {
      const li = document.createElement('li'), input = document.createElement('input'), copy = document.createElement('button');
      input.type = 'text'; input.readOnly = true; input.value = link; input.setAttribute('aria-label', 'The network link');
      copy.type = 'button'; copy.className = 'quiet'; copy.textContent = 'Copy';
      copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(link); copy.textContent = 'Copied'; setTimeout(() => (copy.textContent = 'Copy'), 1200); } catch { input.select(); } });
      li.append(input, copy); list.append(li);
    }
    $('#share-meta').textContent = error ? 'Could not share: ' + error
      : on && !links.length ? 'This computer has no network address. Connect it to a network and open Share again.'
      : on && links.length > 1 ? 'One link per network this computer is on; send the one for the network you share with the other person.'
      : on && s.fixed ? 'parley serve was started with --host, so the network link stays on until it stops.' : '';
  }
  async function refreshShare() { try { shareState = await shareCall('GET'); renderShare(); } catch {} }
  function closeShare() { shareSheet.hidden = true; }
  shareBtn.addEventListener('click', () => { shareSheet.hidden = false; renderShare(); refreshShare(); });
  $('#share-make').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try { shareState = await shareCall('POST'); renderShare(); const i = $('#share-links input'); if (i) i.select(); }
    catch (x) { renderShare(x.message); }
    finally { e.target.disabled = false; }
  });
  $('#share-stop').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try { shareState = await shareCall('DELETE'); renderShare(); notice('Stopped sharing: the network link no longer works'); }
    catch (x) { renderShare(x.message); }
    finally { e.target.disabled = false; }
  });
  $('#share-close').addEventListener('click', closeShare);
  shareSheet.addEventListener('click', (e) => { if (e.target === shareSheet) closeShare(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !shareSheet.hidden) closeShare(); });
  // Only this machine's page on a parley server gets an answer; elsewhere the button stays hidden.
  if (!DATA.static) shareCall('GET').then((s) => { shareState = s; shareBtn.hidden = false; renderShare(); }, () => {});

`
