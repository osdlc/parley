/**
 * The links a source opens through, built in the page from an absolute path (`localPath` in
 * doc.ts: `/` separators, a drive as `/C:/…`). Each scheme is fixed here; the path is only ever
 * percent-encoded into it, so no path can change the scheme or leave the attribute.
 *
 * Schemes, and what each was checked against:
 * - VS Code `vscode://file/<path>:<line>`: the form VS Code's handler reads. It takes the URL's
 *   path as the file path, so `/home/x` works; a double slash (`file//home/…`) would become a
 *   `\\home\…` network path on Windows.
 * - Cursor `cursor://file/<path>:<line>`: Cursor.app registers the `cursor` scheme (its
 *   Info.plist CFBundleURLSchemes, and `urlProtocol: "cursor"` in product.json). It is a VS Code
 *   fork, so the VS Code `/file/<path>:<line>` handler applies.
 * - Zed `zed://file/<path>:<line>`: Zed's open_listener strips `zed://file`, decodes the rest
 *   and parses the `:line` suffix as its CLI does.
 * - JetBrains `<scheme>://open?file=<path>&line=<line>`: the handler is IntelliJ's
 *   CommandLineProcessor, which reads open, file, line and column. Each IDE registers its own
 *   scheme (checked in each app's Info.plist): IntelliJ IDEA `idea`, WebStorm `webstorm`, PyCharm
 *   `pycharm`, RustRover `rustrover`. Other JetBrains IDEs are left out until checked.
 */
export const SOURCE_URLS_JS = `\
  // A path's segments percent-encoded, a drive letter's colon kept: /C:/a b → /C:/a%20b.
  function urlPath(p) { return p.split('/').map((s, i) => (i === 1 && /^[A-Za-z]:$/.test(s) ? s : encodeURIComponent(s))).join('/'); }
  // The path as the reader's system writes it: /C:/x → C:/x.
  function nativePath(p) { return p.replace(/^\\/([A-Za-z]:)/, '$1'); }
  // The checkout folder (absolute: / or a drive, as saveRoot checks) joined with a repo path.
  function joinPath(root, rel) { const r = root.trim().replaceAll('\\\\', '/').replace(/\\/+$/, ''); return (/^[A-Za-z]:/.test(r) ? '/' : '') + r + '/' + rel; }
  function fileUrl(p) { return 'file://' + urlPath(p); }
  function jetbrains(scheme, p, l) { return scheme + '://open?file=' + encodeURIComponent(nativePath(p)) + '&line=' + l; }
  const EDITORS = {
    vscode: (p, l) => 'vscode://file' + urlPath(p) + ':' + l,
    cursor: (p, l) => 'cursor://file' + urlPath(p) + ':' + l,
    zed: (p, l) => 'zed://file' + urlPath(p) + ':' + l,
    idea: (p, l) => jetbrains('idea', p, l),
    webstorm: (p, l) => jetbrains('webstorm', p, l),
    pycharm: (p, l) => jetbrains('pycharm', p, l),
    rustrover: (p, l) => jetbrains('rustrover', p, l),
    file: (p) => fileUrl(p),
  };
  // The link for an absolute path and a line in the chosen editor; VS Code for an unknown one.
  function editorUrl(editor, p, line) { const l = Number.parseInt(line, 10) > 0 ? Number.parseInt(line, 10) : 1; return (Object.hasOwn(EDITORS, editor) ? EDITORS[editor] : EDITORS.vscode)(p, l); }
`
