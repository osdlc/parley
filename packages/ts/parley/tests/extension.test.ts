/**
 * Repo extension blocks end to end. Off by default: no command imports a module that
 * `parley.config.json` names; a command that reads documents prints one stderr line naming the
 * config it ignores and how a person opts in, and a custom type fails as unknown. Opted in
 * (`PARLEY_EXPERIMENTAL_EXTENSIONS=1`), the CLI loads a trusted config's modules, and `check`,
 * `render`, `serve`, `blocks`, `block` and `schema` treat the new type like a built-in. Untrusted
 * configs and `parley trust` are in trust.test.ts. Each test works in a copy of
 * `fixtures/extension`, the worked example in docs/guide/extending.md, with its own state folder so no
 * other parley server is seen.
 */
import { spawn } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { spawnRunner } from '@osdlc/command-seam'
import { afterAll, describe, expect, test } from 'vitest'

import { configHash } from '../src/lib/extensions.ts'
import { trust } from '../src/lib/trust.ts'
import { NODE_TS } from './node-ts.ts'

const ENTRY = join(import.meta.dirname, '../scripts/bundle-entry.ts')
const FIXTURE = join(import.meta.dirname, 'fixtures/extension')
const root = realpathSync(mkdtempSync(join(tmpdir(), 'parley-ext-')))
const state = join(root, 'state')
const home = join(root, 'home')
mkdirSync(state)
mkdirSync(home)
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** Records trust for the config in `dir` as it is now, as `parley trust` does. */
function trusted(dir: string): void {
  const config = join(realpathSync(dir), 'parley.config.json')
  const { hash, entries } = configHash(config)
  trust(config, hash, entries, join(state, 'parley', 'trust.json'))
}

let n = 0
/**
 * A fresh copy of the fixture project, with a `.git` so the config search stops there. Its config
 * also names a module that writes `ran` beside it when it is imported.
 */
function project(): { dir: string; ran: string } {
  const dir = join(root, `p${n++}`)
  cpSync(FIXTURE, dir, { recursive: true })
  mkdirSync(join(dir, '.git'))
  const ran = join(dir, 'ran')
  writeFileSync(
    join(dir, 'blocks/trap.mjs'),
    `import { writeFileSync } from 'node:fs'
     writeFileSync(${JSON.stringify(ran)}, 'x')
     export default []`,
  )
  writeFileSync(
    join(dir, 'parley.config.json'),
    JSON.stringify({ blocks: ['./blocks/trap.mjs', './blocks/gauge.mjs'] }),
  )
  return { dir, ran }
}

/** A fresh copy of the fixture project as it is, its config trusted. */
function loaded(): string {
  const dir = join(root, `p${n++}`)
  cpSync(FIXTURE, dir, { recursive: true })
  mkdirSync(join(dir, '.git'))
  trusted(dir)
  return dir
}

const env = (extra: Record<string, string> = {}) => ({
  PATH: process.env.PATH ?? '',
  XDG_STATE_HOME: state,
  HOME: home,
  ...extra,
})

function parley(cwd: string, args: string[], extra: Record<string, string> = {}) {
  const r = spawnRunner(process.execPath).run([...NODE_TS, ENTRY, ...args], {
    cwd,
    env: env(extra),
  })
  return { code: r.exitCode, out: r.stdout, err: r.stderr }
}

/** `parley` with repo extensions turned on. */
const on = (cwd: string, args: string[], extra: Record<string, string> = {}) =>
  parley(cwd, args, { PARLEY_EXPERIMENTAL_EXTENSIONS: '1', ...extra })

const NOTE = 'parley: repo extensions are experimental and off; not loading '
const noted = (dir: string) =>
  `${NOTE}${join(dir, 'parley.config.json')} (a person can opt in with PARLEY_EXPERIMENTAL_EXTENSIONS=1; see parley help trust)\n`

describe('off by default: a repo config is not loaded', () => {
  test("the config is searched from the document's folder, not the working directory", () => {
    const { dir } = project()
    const elsewhere = join(root, `elsewhere${n++}`)
    mkdirSync(elsewhere)
    const r = parley(elsewhere, ['check', join(dir, 'docs/plain.json')])
    expect(r.code, r.out + r.err).toBe(0)
    expect(r.err).toContain(noted(dir))
  })

  test('a project with no .git still gets the note when run from its root', () => {
    const { dir } = project()
    rmSync(join(dir, '.git'), { recursive: true })
    const r = parley(dir, ['check', 'docs/plain.json'])
    expect(r.code, r.out + r.err).toBe(0)
    expect(r.err).toContain(noted(dir))
  })

  test.each([
    ['new', ['n1']],
    ['answers', ['demo']],
  ] as const)(
    '%s notes the config of the folder it is given, not the working directory',
    (cmd, rest) => {
      const { dir } = project()
      const elsewhere = join(root, `elsewhere${n++}`)
      mkdirSync(elsewhere)
      const r = parley(elsewhere, [cmd, ...rest, join(dir, 'docs')])
      expect(r.err).toContain(noted(dir))
    },
  )

  test.each([
    ['check', 'docs/plain.json'],
    ['render', 'docs/plain.json', '--format', 'md'],
    ['blocks'],
    ['schema'],
  ])('%s imports no module and prints one note naming the config', (...args) => {
    const { dir, ran } = project()
    const r = parley(dir, args)
    expect(r.code, r.out + r.err).toBe(0)
    expect(existsSync(ran)).toBe(false)
    expect(r.err).toContain(noted(dir))
    expect(r.err.split(NOTE).length).toBe(2)
  })

  test('a custom type fails as unknown, and check does not point at the config', () => {
    const { dir, ran } = project()
    const r = parley(dir, ['check', 'docs/gauge-demo.json'])
    expect(r.code).toBe(1)
    expect(existsSync(ran)).toBe(false)
    expect(r.out + r.err).toContain('unknown type "gauge"')
    expect(r.out).not.toContain('parley.config.json')
  })

  test('blocks does not list the custom type', () => {
    expect(parley(project().dir, ['blocks', 'data']).out).not.toContain('gauge')
  })

  test.each([['stop'], ['status'], ['help']])('%s prints no note', (...args) => {
    const { dir, ran } = project()
    const r = parley(dir, args)
    expect(existsSync(ran)).toBe(false)
    expect(r.err).not.toContain(NOTE)
  })

  test('a config in the home folder is not noted', () => {
    writeFileSync(join(home, 'parley.config.json'), JSON.stringify({ blocks: ['./x.mjs'] }))
    writeFileSync(
      join(home, 'plain.json'),
      JSON.stringify({ id: 'plain', title: 'P', created: '2026-10-23', blocks: [] }),
    )
    try {
      const r = parley(home, ['check', 'plain.json'])
      expect(r.err).not.toContain(NOTE)
    } finally {
      rmSync(join(home, 'parley.config.json'))
    }
  })

  test('a config that is not JSON is still only noted', () => {
    const { dir } = project()
    writeFileSync(join(dir, 'parley.config.json'), '{ not json')
    const r = parley(dir, ['check', 'docs/plain.json'])
    expect(r.code, r.out + r.err).toBe(0)
    expect(r.err).toContain(NOTE)
  })

  test('a trusted config still loads nothing without the opt-in', () => {
    const { dir, ran } = project()
    trusted(dir)
    const r = parley(dir, ['check', 'docs/gauge-demo.json'])
    expect(r.code).toBe(1)
    expect(existsSync(ran)).toBe(false)
    expect(r.err).toContain(noted(dir))
  })

  test('PARLEY_NO_EXTENSIONS silences the note', () => {
    const { dir } = project()
    const r = parley(dir, ['check', 'docs/plain.json'], { PARLEY_NO_EXTENSIONS: '1' })
    expect(r.code, r.out + r.err).toBe(0)
    expect(r.err).not.toContain(NOTE)
  })
})

describe('opted in', () => {
  describe('check', () => {
    test('passes a document that uses the custom block, and says what it loaded', () => {
      const dir = loaded()
      const r = on(dir, ['check', 'docs/gauge-demo.json'])
      expect(r.err).toContain('loading ./blocks/gauge.mjs')
      expect(r.err).toContain('extension code runs with your rights')
      expect(r.code, r.out + r.err).toBe(0)
    })

    test('applies the extension check', () => {
      const dir = loaded()
      writeFileSync(
        join(dir, 'docs/over.json'),
        JSON.stringify({
          id: 'over',
          title: 'Over',
          created: '2026-10-22',
          blocks: [{ id: 'cpu', type: 'gauge', label: 'CPU', value: 140 }],
        }),
      )
      const r = on(dir, ['check', 'docs/over.json'])
      expect(r.code).toBe(1)
      expect(r.out + r.err).toContain('`value` is above `max`')
    })

    test('applies the extension shape', () => {
      const dir = loaded()
      writeFileSync(
        join(dir, 'docs/shape.json'),
        JSON.stringify({
          id: 'shape',
          title: 'Shape',
          created: '2026-10-22',
          blocks: [{ id: 'cpu', type: 'gauge', label: 'CPU' }],
        }),
      )
      const r = on(dir, ['check', 'docs/shape.json'])
      expect(r.code).toBe(1)
      expect(r.out + r.err).toContain('value')
    })

    test('without the config the type is unknown and the message names the config', () => {
      const dir = loaded()
      rmSync(join(dir, 'parley.config.json'))
      const r = on(dir, ['check', 'docs/gauge-demo.json'])
      expect(r.code).toBe(1)
      expect(r.out + r.err).toContain('unknown type "gauge"')
      const line = r.out.split('\n').find((l) => l.includes('unknown type'))!
      expect(line).not.toContain('parley.config.json')
      expect(r.out).toMatch(/next: edit parley\.config\.json/)
    })

    test('PARLEY_NO_EXTENSIONS loads nothing', () => {
      const dir = loaded()
      const r = on(dir, ['check', 'docs/gauge-demo.json'], { PARLEY_NO_EXTENSIONS: '1' })
      expect(r.code).toBe(1)
      expect(r.err).not.toContain('loading')
      expect(r.out).not.toContain('parley.config.json')
    })
  })

  describe('discovery', () => {
    test('blocks lists the type under its category', () => {
      const r = on(loaded(), ['blocks', 'data'])
      expect(r.code).toBe(0)
      expect(r.out).toContain('gauge')
      expect(r.out).toContain('One value drawn against a maximum')
    })

    test('block shows its fields and notes from the extension module', () => {
      const r = on(loaded(), ['block', 'gauge', '--json'])
      const j = JSON.parse(r.out) as Record<string, any>
      expect(j.category).toBe('data')
      expect(j.fields.map((f: { path: string }) => f.path)).toEqual(['label', 'value', 'max'])
      expect(j.fields[2].meaning).toBe('The top of the scale. Default 100.')
      expect(j.example.type).toBe('gauge')
    })

    test('schema holds the type', () => {
      const r = on(loaded(), ['schema', 'gauge'])
      const j = JSON.parse(r.out) as Record<string, any>
      expect(j.properties.type.const).toBe('gauge')
      expect(j.description).toBe('One measured value drawn against a maximum.')
      const doc = JSON.parse(on(loaded(), ['schema']).out) as Record<string, any>
      expect(doc.$defs['gauge-block']).toBeDefined()
    })

    test('the markdown form comes from the extension', () => {
      const dir = loaded()
      const r = on(dir, ['render', 'docs/gauge-demo.json', '--format', 'md'])
      expect(r.out + r.err).toContain('CPU: 40 of 100')
    })

    test('found from the folder of the document, not the current folder', () => {
      const dir = loaded()
      const r = on(root, ['check', join(dir, 'docs/gauge-demo.json')])
      expect(r.code, r.out + r.err).toBe(0)
    })
  })

  describe('who loads, and from where', () => {
    /** A config whose module writes `ran` beside it when it is imported. */
    function trap(dir: string) {
      writeFileSync(
        join(dir, 'blocks/trap.mjs'),
        `import { writeFileSync } from 'node:fs'
       writeFileSync(${JSON.stringify(join(dir, 'ran'))}, 'x')
       export default []`,
      )
      writeFileSync(
        join(dir, 'parley.config.json'),
        JSON.stringify({ blocks: ['./blocks/trap.mjs'] }),
      )
      trusted(dir)
      return join(dir, 'ran')
    }

    test('check runs the module and says so first, even when it exports nothing', () => {
      const dir = loaded()
      const ran = trap(dir)
      const r = on(dir, ['check', 'docs/plain.json'])
      expect(existsSync(ran)).toBe(true)
      expect(r.err).toContain('loading ./blocks/trap.mjs')
      expect(r.err).toContain(join(dir, 'parley.config.json'))
    })

    test.each([['stop'], ['status'], ['open', 'plain'], ['help']])(
      '%s runs no module',
      (...args) => {
        const dir = loaded()
        const ran = trap(dir)
        on(dir, args)
        expect(existsSync(ran)).toBe(false)
      },
    )

    test('a config above the repo is not read', () => {
      const outer = join(root, `outer${n++}`)
      mkdirSync(outer)
      const repo = join(outer, 'repo')
      mkdirSync(join(repo, '.git'), { recursive: true })
      mkdirSync(join(repo, 'docs'))
      cpSync(join(FIXTURE, 'docs/plain.json'), join(repo, 'docs/plain.json'))
      cpSync(join(FIXTURE, 'blocks'), join(outer, 'blocks'), { recursive: true })
      const ran = trap(outer)
      const r = on(repo, ['check', 'docs/plain.json'])
      expect(r.code).toBe(0)
      expect(existsSync(ran)).toBe(false)
    })

    test('with no .git on the way: the document folder, then the working directory', () => {
      const outer = join(root, `outer${n++}`)
      mkdirSync(join(outer, 'docs'), { recursive: true })
      cpSync(join(FIXTURE, 'docs/plain.json'), join(outer, 'docs/plain.json'))
      cpSync(join(FIXTURE, 'blocks'), join(outer, 'blocks'), { recursive: true })
      const ran = trap(outer)
      // Not above the document's folder, from another working directory.
      on(root, ['check', join(outer, 'docs/plain.json')])
      expect(existsSync(ran)).toBe(false)
      // From the project's root, as the note does when extensions are off.
      on(outer, ['check', 'docs/plain.json'])
      expect(existsSync(ran)).toBe(true)
    })

    test('a config in the home folder is not read', () => {
      mkdirSync(join(home, 'blocks'), { recursive: true })
      const ran = trap(home)
      writeFileSync(join(home, 'plain.json'), readFileSync(join(FIXTURE, 'docs/plain.json')))
      try {
        on(home, ['check', 'plain.json'])
        expect(existsSync(ran)).toBe(false)
      } finally {
        rmSync(join(home, 'parley.config.json'))
      }
    })

    test('only 1 or true disables loading', () => {
      expect(
        on(loaded(), ['check', 'docs/gauge-demo.json'], { PARLEY_NO_EXTENSIONS: '0' }).code,
      ).toBe(0)
      expect(
        on(loaded(), ['check', 'docs/gauge-demo.json'], { PARLEY_NO_EXTENSIONS: 'true' }).code,
      ).toBe(1)
    })

    test('only 1 or true opts in', () => {
      const dir = loaded()
      expect(
        parley(dir, ['check', 'docs/gauge-demo.json'], { PARLEY_EXPERIMENTAL_EXTENSIONS: '0' })
          .code,
      ).toBe(1)
      expect(
        parley(dir, ['check', 'docs/gauge-demo.json'], { PARLEY_EXPERIMENTAL_EXTENSIONS: 'true' })
          .code,
      ).toBe(0)
    })

    test.each([
      [['get', 'docs/gauge-demo.json', 'cpu']],
      [['set', 'docs/gauge-demo.json', 'cpu', 'value:=50']],
      [['answers', 'gauge-demo', 'docs']],
    ])('%j loads from the document folder', (args) => {
      const dir = loaded()
      const r = on(
        root,
        args.map((a) => (a.startsWith('docs') ? join(dir, a) : a)),
      )
      expect(r.err).toContain('loading ./blocks/gauge.mjs')
    })

    test('a module named like a parent folder, "..hidden.mjs", loads', () => {
      const dir = loaded()
      cpSync(join(dir, 'blocks/gauge.mjs'), join(dir, 'blocks/..hidden.mjs'))
      writeFileSync(
        join(dir, 'parley.config.json'),
        JSON.stringify({ blocks: ['./blocks/..hidden.mjs'] }),
      )
      trusted(dir)
      expect(on(dir, ['check', 'docs/gauge-demo.json']).code).toBe(0)
    })

    test('the search starts from the path argument, not an option value', () => {
      const dir = loaded()
      mkdirSync(join(dir, 'elsewhere'))
      // `--out` names a folder with no config above it; the document argument decides.
      const r = on(root, [
        'render',
        join(dir, 'docs/gauge-demo.json'),
        '--out',
        join(root, 'x.html'),
      ])
      expect(r.code, r.err).toBe(0)
    })

    test('new in a folder that does not exist yet searches from its parent', () => {
      const dir = loaded()
      const r = on(dir, ['new', 'fresh', 'docs/sub/deeper'])
      expect(r.err).toContain('loading ./blocks/gauge.mjs')
    })
  })

  describe('a bad config', () => {
    const broken = (config: unknown, module?: string) => {
      const dir = loaded()
      writeFileSync(join(dir, 'parley.config.json'), JSON.stringify(config))
      if (module !== undefined) writeFileSync(join(dir, 'blocks/bad.mjs'), module)
      try {
        trusted(dir)
      } catch {
        // A config trust cannot hash fails the same way when the CLI loads it.
      }
      return on(dir, ['check', 'docs/plain.json'])
    }

    test('a module that does not exist', () => {
      const r = broken({ blocks: ['./blocks/none.mjs'] })
      expect(r.code).toBe(1)
      expect(r.err).toContain('does not exist')
    })

    test('a module outside the config folder', () => {
      writeFileSync(join(root, 'outside.mjs'), 'export default []')
      const r = broken({ blocks: ['../outside.mjs'] })
      expect(r.code).toBe(1)
      expect(r.err).toContain('outside the folder of the config')
    })

    test('a config that is not a list of paths', () => {
      expect(broken({ blocks: 'x' }).err).toContain('`blocks` must be a list of module paths')
    })

    test('a definition defineBlock rejects', () => {
      const r = broken({ blocks: ['./blocks/bad.mjs'] }, 'export default { type: "Bad" }')
      expect(r.code).toBe(1)
      expect(r.err).toContain('bad.mjs')
      expect(r.err).toContain('lower-case words')
    })

    test('a type a built-in holds', () => {
      const r = broken(
        { blocks: ['./blocks/bad.mjs'] },
        `import g from './gauge.mjs'
       export default (api) => ({ ...g(api), type: 'prose', example: { id: 'p', type: 'prose' } })`,
      )
      expect(r.code).toBe(1)
      expect(r.err).toContain('already registered')
    })

    test('an example that fails check', () => {
      const r = broken(
        { blocks: ['./blocks/bad.mjs'] },
        `import g from './gauge.mjs'
       export default (api) => ({ ...g(api), example: { id: 'g', type: 'gauge', label: 'x', value: 500 } })`,
      )
      expect(r.code).toBe(1)
      expect(r.err).toContain('example of "gauge" fails check')
    })

    test('a module that throws', () => {
      const r = broken({ blocks: ['./blocks/bad.mjs'] }, 'throw new Error("boom")')
      expect(r.code).toBe(1)
      expect(r.err).toContain('boom')
    })

    test('with --json the failure is the envelope', () => {
      const dir = loaded()
      writeFileSync(join(dir, 'parley.config.json'), '{ not json')
      const r = on(dir, ['check', 'docs/plain.json', '--json'])
      expect(r.code).toBe(1)
      expect(JSON.parse(r.out)).toMatchObject({
        ok: false,
        command: 'check',
        error: { code: 'extension' },
      })
    })

    test('help still runs', () => {
      const dir = loaded()
      writeFileSync(join(dir, 'parley.config.json'), '{ not json')
      expect(on(dir, ['help']).code).toBe(0)
    })
  })

  describe('serve', () => {
    async function serve(dir: string) {
      const child = spawn(
        process.execPath,
        [...NODE_TS, ENTRY, 'serve', join(dir, 'docs'), '--port', '0', '--json'],
        {
          cwd: dir,
          env: env({ PARLEY_EXPERIMENTAL_EXTENSIONS: '1' }),
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      )
      let out = ''
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error(`no output: ${out}`)), 20_000)
        child.stdout.on('data', (d) => {
          out += d
          if (out.includes('\n')) {
            clearTimeout(t)
            resolve()
          }
        })
      })
      return {
        child,
        url: (JSON.parse(out.split('\n')[0]!) as { url: string }).url.replace(/\/$/, ''),
      }
    }

    test('draws the custom block, with its styles only on pages that use it', async () => {
      const { child, url } = await serve(loaded())
      try {
        const page = await (await fetch(`${url}/d/gauge-demo`)).text()
        expect(page).toContain('<meter value="40" max="100">')
        expect(page).toContain('.gauge{display:flex')
        const plain = await (await fetch(`${url}/d/plain`)).text()
        expect(plain).not.toContain('.gauge{display:flex')
      } finally {
        child.kill()
      }
    }, 60_000)
  })
})
