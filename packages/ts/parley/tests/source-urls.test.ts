/** The editor and file:// links the page builds for a source, run as the page runs them. */
import { describe, expect, test } from 'vitest'

import { localPath } from '../src/lib/doc.ts'
import { SOURCE_URLS_JS } from '../src/lib/page/source-urls.ts'

const { editorUrl, fileUrl, joinPath, nativePath } = new Function(
  `${SOURCE_URLS_JS}; return { editorUrl, fileUrl, joinPath, nativePath }`,
)() as {
  editorUrl(editor: string, path: string, line: unknown): string
  fileUrl(path: string): string
  joinPath(root: string, rel: string): string
  nativePath(path: string): string
}

describe('editor links', () => {
  const path = '/home/me/r/src/a.ts'
  test('each editor, from its fixed scheme', () => {
    expect(editorUrl('vscode', path, '5')).toBe('vscode://file/home/me/r/src/a.ts:5')
    expect(editorUrl('cursor', path, '5')).toBe('cursor://file/home/me/r/src/a.ts:5')
    expect(editorUrl('zed', path, '5')).toBe('zed://file/home/me/r/src/a.ts:5')
    for (const s of ['webstorm', 'pycharm', 'rustrover']) {
      expect(editorUrl(s, path, '5')).toBe(`${s}://open?file=%2Fhome%2Fme%2Fr%2Fsrc%2Fa.ts&line=5`)
    }
    expect(editorUrl('idea', path, '5')).toBe(
      'idea://open?file=%2Fhome%2Fme%2Fr%2Fsrc%2Fa.ts&line=5',
    )
    expect(editorUrl('file', path, '5')).toBe('file:///home/me/r/src/a.ts')
  })
  test('an unknown editor or a bad line falls back to VS Code and line 1', () => {
    for (const editor of ['subl', 'javascript', '__proto__', 'constructor', 'toString', ''])
      expect(editorUrl(editor, path, '5')).toBe('vscode://file/home/me/r/src/a.ts:5')
    for (const line of ['', 'x', '-3', '0', undefined, '1"onclick'])
      expect(editorUrl('vscode', path, line)).toBe('vscode://file/home/me/r/src/a.ts:1')
  })
  test('a hostile path is encoded inside the scheme, never ending it', () => {
    const hostile = '/x/a "b" <c> #d ?e %f \'g\' :h.ts'
    const enc = "/x/a%20%22b%22%20%3Cc%3E%20%23d%20%3Fe%20%25f%20'g'%20%3Ah.ts"
    expect(fileUrl(hostile)).toBe(`file://${enc}`)
    for (const editor of ['vscode', 'cursor', 'zed']) {
      const url = editorUrl(editor, hostile, 2)
      expect(url).toBe(`${editor}://file${enc}:2`)
      expect(url).not.toMatch(/[\s"<>#?]/)
    }
    const idea = editorUrl('idea', hostile, 2)
    expect(idea.startsWith('idea://open?file=')).toBe(true)
    expect(idea.split('&')).toHaveLength(2)
    expect(decodeURIComponent(idea.slice(17, idea.indexOf('&')))).toBe(hostile)
  })
  test('a scheme in the path stays a path', () => {
    expect(editorUrl('vscode', '/javascript:alert(1)//x', 1)).toBe(
      'vscode://file/javascript%3Aalert(1)//x:1',
    )
  })
  test('a Windows drive keeps its colon as written', () => {
    const win = localPath('C:\\Users\\me\\a b.ts')!
    expect(win).toBe('/C:/Users/me/a b.ts')
    expect(fileUrl(win)).toBe('file:///C:/Users/me/a%20b.ts')
    expect(editorUrl('vscode', win, 3)).toBe('vscode://file/C:/Users/me/a%20b.ts:3')
    expect(editorUrl('zed', win, 3)).toBe('zed://file/C:/Users/me/a%20b.ts:3')
    expect(editorUrl('idea', win, 3)).toBe('idea://open?file=C%3A%2FUsers%2Fme%2Fa%20b.ts&line=3')
    expect(nativePath(win)).toBe('C:/Users/me/a b.ts')
    // A colon later in the path is still encoded.
    expect(fileUrl('/x/C:/a')).toBe('file:///x/C%3A/a')
  })
  test('the checkout folder joins a repo path, however it was typed', () => {
    expect(joinPath('/home/me/r/', 'src/a.ts')).toBe('/home/me/r/src/a.ts')
    expect(joinPath(' /home/me/r ', 'src/a.ts')).toBe('/home/me/r/src/a.ts')
    expect(joinPath('C:\\src\\r\\', 'a.ts')).toBe('/C:/src/r/a.ts')
  })
})
