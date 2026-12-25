/**
 * The parley server's project files: which paths `/f/` may serve, how `[[wikilinks]]` resolve,
 * the link policy of both markdown renderers, the code highlighter, and the server's own
 * guards (Host check, malformed escapes, media headers). A throwaway git repo stands in for the
 * project, built here with the real `git`.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { spawnRunner } from '@osdlc/command-seam'

import { localPath, prose, repoKey, repoPath, sourceLinks } from '../src/lib/doc.ts'
import { renderMarkdownFile } from '../src/lib/file-view.ts'
import { ProjectFiles } from '../src/lib/files.ts'
import { highlightLines } from '../src/lib/highlight.ts'
import { startServer, type Server } from '../src/commands/serve.ts'

const gitRunner = spawnRunner('git')
const git = (cwd: string, ...args: string[]) =>
  gitRunner.run(args, { cwd, env: { GIT_CONFIG_GLOBAL: '/dev/null' } })

let base: string
let root: string
let outside: string
let files: ProjectFiles

function put(rel: string, content: string | Buffer) {
  mkdirSync(dirname(join(root, rel)), { recursive: true })
  writeFileSync(join(root, rel), content)
}

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'parley-files-'))
  root = join(base, 'repo')
  outside = join(base, 'outside.txt')
  mkdirSync(root)
  writeFileSync(outside, 'secret')
  git(root, 'init', '-q')
  put('.gitignore', 'ignored.txt\n')
  put('ignored.txt', 'nope')
  put('src/app.ts', 'export const a = 1\n')
  put('..foo', 'dotdot name')
  put('docs/D-ABCD-module-graph.md', '# Graph\n')
  put('docs/notes/other.md', '# Other\n')
  put('docs/notes/sibling.md', '# Sibling\n')
  put('sibling.md', '# Root sibling\n')
  put('archive/sibling.md', '# Archived\n')
  put('archive/D-ABCD-old.md', '# Old\n')
  put('pic.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]))
  put('vector.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
  put('blob.bin', Buffer.from([1, 2, 0, 3]))
  put('clip.mp4', '0123456789')
  put('docs/parley/x/clip.webm', '0123456789')
  put('big.txt', 'x'.repeat(1024 * 1024 + 1))
  symlinkSync(outside, join(root, 'escape.txt'))
  symlinkSync(join(root, 'src/app.ts'), join(root, 'inside-link.ts'))
  symlinkSync('ignored.txt', join(root, 'ignored-link.txt'))
  put('docs/parley/x/evil.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>')
  mkdirSync(join(root, 'docs/parley/x/folder.png'))
  symlinkSync(outside, join(root, 'docs/parley/x/outside.png'))
  git(root, 'add', '-A')
  files = new ProjectFiles(root)
})
afterAll(() => rmSync(base, { recursive: true, force: true }))

describe('ProjectFiles.file', () => {
  test('serves a tracked text file', () => {
    expect(files.file('src/app.ts')?.path).toMatch(/src\/app\.ts$/)
    expect(files.file('src/app.ts')?.media).toBeUndefined()
  })
  test('refuses absolute paths and any .. segment', () => {
    expect(files.file('/etc/passwd')).toBeUndefined()
    expect(files.file('../outside.txt')).toBeUndefined()
    expect(files.file('src/../../outside.txt')).toBeUndefined()
    expect(files.file('..')).toBeUndefined()
  })
  test('a name that merely starts with .. is a normal file', () => {
    expect(files.file('..foo')).toBeDefined()
  })
  test('refuses a symlink that points outside the root, allows one inside', () => {
    expect(files.file('escape.txt')).toBeUndefined()
    expect(files.file('inside-link.ts')).toBeDefined()
  })
  test('refuses a tracked symlink whose target git ignores', () => {
    expect(files.file('ignored-link.txt')).toBeUndefined()
  })
  test('refuses ignored and unlisted files', () => {
    expect(files.file('ignored.txt')).toBeUndefined()
    expect(files.file('nowhere.txt')).toBeUndefined()
  })
  test('media gets its content type, binary and oversize text are refused', () => {
    expect(files.file('pic.png')?.media).toBe('image/png')
    expect(files.file('vector.svg')?.media).toBe('image/svg+xml')
    expect(files.file('blob.bin')).toBeUndefined()
    expect(files.file('big.txt')).toBeUndefined()
  })
  test('serves nothing outside a git checkout', () => {
    const plain = mkdtempSync(join(base, 'plain-'))
    writeFileSync(join(plain, 'a.txt'), 'a')
    const f = new ProjectFiles(plain)
    expect(f.listed).toBe(false)
    expect(f.file('a.txt')).toBeUndefined()
    expect(files.listed).toBe(true)
  })
})

describe('ProjectFiles.resolve', () => {
  test('an exact name, with or without .md, label and heading', () => {
    expect(files.resolve('other')).toBe('docs/notes/other.md')
    expect(files.resolve('other.md')).toBe('docs/notes/other.md')
    expect(files.resolve('other|the label#heading')).toBe('docs/notes/other.md')
  })
  test('a path-form name is tried beside the linking file, then from the root', () => {
    expect(files.resolve('sibling.md', 'docs/notes')).toBe('docs/notes/sibling.md')
    expect(files.resolve('sibling.md', 'archive')).toBe('archive/sibling.md')
    expect(files.resolve('docs/notes/other.md', 'src')).toBe('docs/notes/other.md')
  })
  test('a bare entity ID matches <ID>-<slug>.md, the nearest one winning', () => {
    expect(files.resolve('D-ABCD', 'docs/notes')).toBe('docs/D-ABCD-module-graph.md')
    expect(files.resolve('D-ABCD', 'archive')).toBe('archive/D-ABCD-old.md')
  })
  test('a project-prefixed name never resolves', () => {
    expect(files.resolve('other-repo:D-ABCD')).toBeUndefined()
    expect(files.resolve('slug:other')).toBeUndefined()
  })
  test('a bare name with several matches prefers the repo root', () => {
    expect(files.resolve('sibling')).toBe('sibling.md')
  })
})

describe('link policy', () => {
  const md = (text: string) => renderMarkdownFile(text, 'docs/a/page.md')
  test('markdown: unsafe schemes are plain text', () => {
    for (const bad of [
      'javascript:alert',
      'JavaScript:alert',
      'data:text/html,x',
      'file:///etc/passwd',
      'vbscript:x',
    ]) {
      const html = md(`[click](${bad})`)
      expect(html).toBe('<p>click</p>')
    }
    expect(md('![pic](data:image/png;base64,AAAA)')).toBe('<p>pic</p>')
    expect(md('![pic](javascript:alert)')).toBe('<p>pic</p>')
  })
  test('markdown: http, https, mailto and fragments pass as written', () => {
    expect(md('[a](https://x.test/p?q=1)')).toContain(
      '<a href="https://x.test/p?q=1" target="_blank" rel="noopener">a</a>',
    )
    expect(md('[a](http://x.test)')).toContain('href="http://x.test"')
    expect(md('[m](mailto:me@x.test)')).toContain('<a href="mailto:me@x.test">m</a>')
    expect(md('[f](#part)')).toContain('<a href="#part">f</a>')
    expect(md('![p](https://x.test/p.png)')).toContain('<img src="https://x.test/p.png" alt="p">')
  })
  test('markdown: a relative path is rebased and encoded per segment', () => {
    expect(md('[a](../b/c%20d%23e%25f.md#sec)')).toContain('href="/f/docs/b/c%20d%23e%25f.md#sec"')
    expect(md('![p](pic.png)')).toContain('<img src="/f/docs/a/pic.png" alt="p">')
    expect(md('[up](../../../../etc/passwd)')).toBe('<p>up</p>')
  })
  test('prose: the same policy', () => {
    expect(prose('[x](javascript:alert)')).toBe('<p>x</p>')
    expect(prose('[x](data:text/html,y)')).toBe('<p>x</p>')
    expect(prose('[m](mailto:me@x.test)')).toContain('href="mailto:me@x.test"')
    expect(prose('[m](mailto:me@x.test)')).not.toContain('/f/')
    expect(prose('[f](#part)')).toContain('<a href="#part">f</a>')
    expect(prose('[f](#part)')).not.toContain('/f/')
    expect(prose('[w](https://x.test)')).toContain('target="_blank"')
    expect(prose('[p](./src/a%20b%23c.ts)')).toContain(
      'class="file-link" href="/f/src/a%20b%23c.ts"',
    )
  })
  test('source View links encode the path', () => {
    const html = sourceLinks({ uri: 'docs/a b#c.md' }, { remote: 'x', commit: 'y' } as never)
    expect(html).toContain('href="/f/docs/a%20b%23c.md"')
  })
  test('emphasis marks inside a link target stay as written', () => {
    const html = md('[x](https://example.com/*star*/y) and *this*')
    expect(html).toContain('href="https://example.com/*star*/y"')
    expect(html).toContain('<em>this</em>')
    expect(html.match(/<em>/g)).toHaveLength(1)
    expect(md('[*a* b](https://example.com/_x_)')).toContain(
      '<a href="https://example.com/_x_" target="_blank" rel="noopener"><em>a</em> b</a>',
    )
  })
  test('a wikilink falls back to /w/ with its name encoded once', () => {
    expect(md('[[Q&A]]')).toContain('href="/w/Q%26A"')
  })
})

describe('source links', () => {
  const repo = { remote: 'https://github.com/o/r', commit: 'abc1234' }
  test("carry the repo path only; the page joins it with the reader's checkout folder", () => {
    const html = sourceLinks({ uri: 'src/a.ts', range: range(4) }, repo)
    expect(html).toContain('class="src-local" data-rel="src/a.ts" data-line="5">src/a.ts:5</a>')
    expect(html).toContain('href="https://github.com/o/r/blob/abc1234/src/a.ts#L5"')
    expect(html).not.toContain('vscode:')
  })
  test('a home, drive or backslash path is not a repo path', () => {
    for (const uri of ['~/r/a.ts', 'C:\\r\\a.ts', '\\\\host\\r\\a.ts', '../a.ts'])
      expect(repoPath(uri)).toBeUndefined()
    expect(repoPath('./src/a.ts')).toBe('src/a.ts')
  })
  test('one checkout folder key per repository, however its remote is written', () => {
    for (const r of [
      'https://github.com/O/r',
      'https://github.com/o/r.git',
      'https://github.com/o/r/',
      'git@github.com:o/r.git',
      'ssh://git@github.com/o/r',
    ])
      expect(repoKey(r)).toBe('github.com/o/r')
  })
  test('an absolute path shows its file name, its path in data-path, with no GitHub or View link', () => {
    const cases: [string, string, string][] = [
      ['/Users/me/r/src/a.ts', '/Users/me/r/src/a.ts', 'a.ts'],
      ['file:///Users/me/r/src/a.ts', '/Users/me/r/src/a.ts', 'a.ts'],
      ['file://localhost/Users/me/r/a%20b.ts', '/Users/me/r/a b.ts', 'a b.ts'],
      ['file:///C%3A/Users/me/r/src/a.ts', '/C:/Users/me/r/src/a.ts', 'a.ts'],
      ['C:\\Users\\me\\r\\src\\a.ts', '/C:/Users/me/r/src/a.ts', 'a.ts'],
      ['/Users/me/my file.ts', '/Users/me/my file.ts', 'my file.ts'],
      ['/Users/me/"<x>".ts', '/Users/me/&quot;&lt;x&gt;&quot;.ts', '&quot;&lt;x&gt;&quot;.ts'],
    ]
    for (const [uri, path, name] of cases) {
      const html = sourceLinks({ uri, range: range(4) }, repo)
      expect(html).toContain(`<a class="src-abs" data-path="${path}" data-line="5">${name}:5</a>`)
      expect(html).not.toContain('href=')
      expect(html).not.toContain('src-view')
    }
  })
  test('a folder or a network share shows its name, unlinked', () => {
    const cases: [string, string][] = [
      ['/', '/'],
      ['file:///Users/me/r/', 'r'],
      ['file://host/share/a.ts', 'a.ts'],
      ['//host/share/a.ts', 'a.ts'],
      ['\\\\host\\share\\a.ts', 'a.ts'],
      ['src/', 'src'],
    ]
    for (const [uri, name] of cases) {
      const html = sourceLinks({ uri }, repo)
      expect(html).toContain(`<span class="src-path">${name}</span>`)
      expect(html).not.toContain('<a ')
    }
  })
  test('localPath keeps a local file and refuses the rest', () => {
    expect(localPath('/a/b.ts')).toBe('/a/b.ts')
    expect(localPath('D:/a/b.ts')).toBe('/D:/a/b.ts')
    for (const uri of [
      '~/a.ts',
      'a.ts',
      'file://host/a.ts',
      'file:///a/',
      'file:///a%ZZ',
      '//h/a',
      'x:a',
    ])
      expect(localPath(uri)).toBeUndefined()
  })
  test('a ~ path shows its file name, unlinked', () => {
    const html = sourceLinks({ uri: '~/r/src/a.ts' }, repo)
    expect(html).toContain('<span class="src-path">a.ts</span>')
    expect(html).not.toContain('~')
  })
})

function range(line: number) {
  return { start: { line, character: 0 }, end: { line, character: 0 } }
}

describe('highlightLines', () => {
  const strip = (h: string) =>
    h
      .replace(/<[^>]*>/g, '')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&quot;', '"')
      .replaceAll('&#39;', "'")
      .replaceAll('&amp;', '&')
  const SAMPLES: Record<string, string> = {
    'a.ts': 'const re = /a"b/g\nconst x = a / b / c // done\n/* open\n still */ let s = `t\nu`\n',
    'a.py': 'def f(x):\n    """doc\n    more"""\n    return x  # <note>\n',
    'a.rs': 'fn main() { let s = "a&b"; /* c */ }\n// \'x\'\n',
    'a.json': '{"a": [1, 2.5e3, true, null], "b": "<tag>"}\n',
    'a.yaml': 'a: 1\nb:\n  - "x"\n  - y # c\n',
    'a.sh': 'echo "$HOME" # hi\nif [ -f x ]; then :; fi\n',
    'a.sql': "select * from t where a = 'x' -- c\n",
    'a.css': 'a > b { color: #fff; /* c */ }\n',
    'a.html': '<div class="a">x &amp; y</div>\n<!-- c -->\n',
    'a.md': '# T\n\n- `code` **b**\n',
    'a.toml': '[a]\nb = "c" # d\n',
    'a.go': 'func main() { x := "s" }\n',
    'a.txt': '<plain> & text\n',
  }
  test('one line in, one line out, and the text is unchanged', () => {
    for (const [name, src] of Object.entries(SAMPLES)) {
      const text = src.replace(/\n$/, '')
      const out = highlightLines(text, name)
      expect(out.length).toBe(text.split('\n').length)
      expect(out.map(strip)).toEqual(text.split('\n'))
    }
  })
  test('a regex literal is one string token, division is not', () => {
    const [re] = highlightLines('const re = /a"b/g', 'a.ts')
    expect(re).toContain('<span class="tk-str">/a&quot;b/g</span>')
    const [div] = highlightLines('const x = a / b / c', 'a.ts')
    expect(div).not.toContain('tk-str')
  })
  test('a long run of whitespace takes linear time', () => {
    for (const [name, text] of [
      ['a.ts', `x =${' '.repeat(100_000)}`],
      ['a.ts', '\n'.repeat(100_000)],
      ['a.yaml', `${' '.repeat(100_000)}k: 1`],
      ['a.toml', `${' '.repeat(100_000)}k = 1`],
    ] as const) {
      const start = performance.now()
      highlightLines(text, name)
      expect(performance.now() - start).toBeLessThan(500)
    }
  })
  test('a file named after an Object.prototype key is plain text', () => {
    expect(highlightLines('a <b>', 'x.constructor')).toEqual(['a &lt;b&gt;'])
    expect(highlightLines('a', 'constructor')).toEqual(['a'])
  })
  test('a block comment spanning lines is closed and reopened on each line', () => {
    const out = highlightLines('/* one\ntwo\nthree */ x', 'a.ts')
    expect(out[0]).toBe('<span class="tk-cm">/* one</span>')
    expect(out[1]).toBe('<span class="tk-cm">two</span>')
    expect(out[2]).toMatch(/^<span class="tk-cm">three \*\/<\/span>/)
  })
})

/** The status line of a raw GET with these header lines; `request()` cannot send two Hosts or none. */
const rawGet = (port: number, lines: string[]) =>
  new Promise<string>((ok, fail) => {
    const s = connect(port, '127.0.0.1')
    let got = ''
    s.on('data', (c) => (got += c))
    s.on('end', () => ok(got.split('\r\n')[0]!))
    s.on('error', fail)
    s.write(['GET /f/src/app.ts HTTP/1.1', ...lines, 'Connection: close', '', ''].join('\r\n'))
  })

describe('the server', () => {
  let server: Server | undefined
  let port = 0
  beforeAll(async () => {
    mkdirSync(join(root, 'docs/parley'), { recursive: true })
    server = startServer({ dir: join(root, 'docs/parley'), port: 0, root })
    port = await server.ready
  })
  afterAll(() => server?.close())

  const get = (path: string, headers: Record<string, string> = {}) =>
    new Promise<{
      status: number
      headers: Record<string, string | string[] | undefined>
      body: string
    }>((ok, fail) => {
      const req = request({ host: '127.0.0.1', port, path, headers }, (res) => {
        let body = ''
        res.on('data', (c) => (body += c))
        res.on('end', () => ok({ status: res.statusCode!, headers: res.headers, body }))
      })
      req.on('error', fail)
      req.end()
    })

  test('serves a tracked file and refuses an ignored one', async () => {
    expect((await get('/f/src/app.ts')).status).toBe(200)
    expect((await get('/f/ignored.txt')).status).toBe(404)
    expect((await get('/f/escape.txt')).status).toBe(404)
  })
  test('a foreign Host is refused, localhost is fine', async () => {
    expect((await get('/f/src/app.ts', { host: 'evil.example' })).status).toBe(403)
    expect((await get('/f/src/app.ts', { host: `localhost:${port}` })).status).toBe(200)
    expect((await get('/f/src/app.ts', { host: `[::1]:${port}` })).status).toBe(200)
  })
  test('a second Host header is 400, whatever its case or value', async () => {
    const good = `Host: 127.0.0.1:${port}`
    expect(await rawGet(port, [good])).toBe('HTTP/1.1 200 OK')
    expect(await rawGet(port, [good, 'Host: evil.example'])).toBe('HTTP/1.1 400 Bad Request')
    expect(await rawGet(port, [good, `host: 127.0.0.1:${port}`])).toBe('HTTP/1.1 400 Bad Request')
    expect(await rawGet(port, [`Host: 127.0.0.1:${port}, evil.example`])).toBe(
      'HTTP/1.1 400 Bad Request',
    )
  })
  test('a request with no Host header is 400, not 403', async () => {
    expect(await rawGet(port, [])).toBe('HTTP/1.1 400 Bad Request')
  })
  test('a Host with a malformed port is answered, and the server stays up', async () => {
    expect((await get('/f/src/app.ts', { host: 'localhost:abc' })).status).toBe(200)
    expect((await get('/f/src/app.ts')).status).toBe(200)
  })
  test('a malformed percent escape is 400, not 500', async () => {
    expect((await get('/f/%E0%A4%A')).status).toBe(400)
    expect((await get('/w/%E0%A4%A')).status).toBe(400)
  })
  test('/f/ is nosniff; media is also sandboxed and never cached', async () => {
    const text = await get('/f/src/app.ts')
    expect(text.headers['x-content-type-options']).toBe('nosniff')
    const svg = await get('/f/vector.svg')
    expect(svg.status).toBe(200)
    expect(svg.headers['x-content-type-options']).toBe('nosniff')
    expect(svg.headers['content-security-policy']).toBe('sandbox')
    expect(svg.headers['cache-control']).toBe('no-store')
    expect((await get('/f/nowhere')).headers['x-content-type-options']).toBe('nosniff')
  })
  test('/x/ is nosniff and sandboxed as /f/ is', async () => {
    for (const path of ['/x/evil.svg', '/d/x/evil.svg']) {
      const svg = await get(path)
      expect(svg.status).toBe(200)
      expect(svg.headers['x-content-type-options']).toBe('nosniff')
      expect(svg.headers['content-security-policy']).toBe('sandbox')
    }
  })
  test('/x/ answers 404 for a folder, a link out of x/ and an Object.prototype extension', async () => {
    expect((await get('/x/folder.png')).status).toBe(404)
    expect((await get('/x/outside.png')).status).toBe(404)
    expect((await get('/x/a.constructor')).status).toBe(404)
  })
  test('/f/ refuses a tracked link to an ignored file', async () => {
    expect((await get('/f/ignored-link.txt')).status).toBe(404)
  })
  test('media from /f/ and /x/ answers byte ranges', async () => {
    for (const path of ['/f/clip.mp4', '/x/clip.webm', '/d/x/clip.webm']) {
      const whole = await get(path)
      expect(whole.status).toBe(200)
      expect(whole.headers['accept-ranges']).toBe('bytes')
      expect(whole.body).toBe('0123456789')
      const part = await get(path, { range: 'bytes=2-5' })
      expect(part.status).toBe(206)
      expect(part.headers['content-range']).toBe('bytes 2-5/10')
      expect(part.headers['content-length']).toBe('4')
      expect(part.body).toBe('2345')
      expect((await get(path, { range: 'bytes=7-' })).body).toBe('789')
      expect((await get(path, { range: 'bytes=-3' })).body).toBe('789')
      expect((await get(path, { range: 'bytes=4-99' })).headers['content-range']).toBe(
        'bytes 4-9/10',
      )
      const past = await get(path, { range: 'bytes=10-' })
      expect(past.status).toBe(416)
      expect(past.headers['content-range']).toBe('bytes */10')
      expect((await get(path, { range: 'bytes=0-1,4-5' })).status).toBe(200)
    }
    expect((await get('/f/clip.mp4')).headers['content-security-policy']).toBe('sandbox')
  })
  test('/w/ redirects to the encoded path', async () => {
    const r = await get('/w/other')
    expect(r.status).toBe(302)
    expect(r.headers.location).toBe('/f/docs/notes/other.md')
  })
})

describe('the server in LAN mode', () => {
  let server: Server | undefined
  let port = 0
  beforeAll(async () => {
    server = startServer({ dir: join(root, 'docs/parley'), port: 0, root, host: '0.0.0.0' })
    port = await server.ready
  })
  afterAll(() => server?.close())

  test('any one Host is accepted, a second is 400, and none is 400', async () => {
    expect(await rawGet(port, ['Host: lan.example'])).toBe('HTTP/1.1 401 Unauthorized')
    expect(await rawGet(port, ['Host: lan.example', 'Host: evil.example'])).toBe(
      'HTTP/1.1 400 Bad Request',
    )
    expect(await rawGet(port, [])).toBe('HTTP/1.1 400 Bad Request')
  })
})
