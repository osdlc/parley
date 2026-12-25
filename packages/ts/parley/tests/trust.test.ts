/**
 * Trust for extension blocks: the records in lib/trust.ts, and the CLI end to end. With repo
 * extensions turned on (`PARLEY_EXPERIMENTAL_EXTENSIONS=1`, set for every CLI run here), a config
 * loads only when `parley trust` recorded it as it is now. Each CLI test works in a copy of
 * `fixtures/extension` under a private XDG_STATE_HOME.
 */
// Long-lived process management: `serve` runs until killed, and trust runs race each other.
import { spawn } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  chmodSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { spawnRunner } from '@osdlc/command-seam'
import { afterAll, describe, expect, test } from 'vitest'

import { configHash } from '../src/lib/extensions.ts'
import { insideRepo, openTrust, revoke, trust, trustState } from '../src/lib/trust.ts'
import { NODE_TS } from './node-ts.ts'

const ENTRY = join(import.meta.dirname, '../scripts/bundle-entry.ts')
const FIXTURE = join(import.meta.dirname, 'fixtures/extension')
const root = realpathSync(mkdtempSync(join(tmpdir(), 'parley-trust-')))
afterAll(() => rmSync(root, { recursive: true, force: true }))

let n = 0
/** A fresh copy of the fixture project, its config not trusted, with its own state folder. */
function project() {
  const dir = join(root, `p${n++}`)
  cpSync(FIXTURE, dir, { recursive: true })
  mkdirSync(join(dir, '.git'))
  // Outside the project: a trust file inside the repo is ignored.
  const state = join(root, `state${n}`)
  const home = join(root, `home${n}`)
  mkdirSync(state)
  mkdirSync(home)
  return { dir, state, home, config: join(dir, 'parley.config.json') }
}
type Project = ReturnType<typeof project>

const env = (p: Project) => ({
  PATH: process.env.PATH ?? '',
  XDG_STATE_HOME: p.state,
  HOME: p.home,
  PARLEY_EXPERIMENTAL_EXTENSIONS: '1',
})

function parley(p: Project, args: string[], cwd = p.dir) {
  const r = spawnRunner(process.execPath).run([...NODE_TS, ENTRY, ...args], {
    cwd,
    env: env(p),
  })
  return { code: r.exitCode, out: r.stdout, err: r.stderr }
}

/** Points the config at a module that writes `ran` when it is imported. */
function trap(p: Project): string {
  const ran = join(p.dir, 'ran')
  writeFileSync(
    join(p.dir, 'blocks/trap.mjs'),
    `import { writeFileSync } from 'node:fs'
     writeFileSync(${JSON.stringify(ran)}, 'x')
     export default []`,
  )
  writeFileSync(p.config, JSON.stringify({ blocks: ['./blocks/trap.mjs'] }))
  return ran
}

describe('records', () => {
  const file = (p: Project) => join(p.state, 'parley', 'trust.json')

  test('the hash covers the config and every file in the module folder but node_modules', () => {
    const p = project()
    const first = configHash(p.config).hash
    expect(first).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(configHash(p.config).hash).toBe(first)
    mkdirSync(join(p.dir, 'blocks/node_modules'))
    writeFileSync(join(p.dir, 'blocks/node_modules/x.js'), '')
    writeFileSync(join(p.dir, 'docs/other.json'), '{}')
    expect(configHash(p.config).hash).toBe(first)
    writeFileSync(join(p.dir, 'blocks/gauge.mjs'), '// edited\n', { flag: 'a' })
    const moduleEdit = configHash(p.config).hash
    expect(moduleEdit).not.toBe(first)
    mkdirSync(join(p.dir, 'blocks/lib'))
    writeFileSync(join(p.dir, 'blocks/lib/helper.mjs'), '')
    const added = configHash(p.config).hash
    expect(added).not.toBe(moduleEdit)
    writeFileSync(p.config, readFileSync(p.config, 'utf8') + '\n')
    expect(configHash(p.config).hash).not.toBe(added)
  })

  test('bytes moved from one file to the next change the hash', () => {
    const p = project()
    writeFileSync(join(p.dir, 'blocks/a.mjs'), 'ab')
    writeFileSync(join(p.dir, 'blocks/b.mjs'), 'c')
    const one = configHash(p.config).hash
    writeFileSync(join(p.dir, 'blocks/a.mjs'), 'a')
    writeFileSync(join(p.dir, 'blocks/b.mjs'), 'bc')
    expect(configHash(p.config).hash).not.toBe(one)
  })

  test('a module at the config folder, a link out of the module folder and too many files are refused', () => {
    const p = project()
    writeFileSync(join(p.dir, 'top.mjs'), 'export default []')
    writeFileSync(p.config, JSON.stringify({ blocks: ['./top.mjs'] }))
    expect(() => configHash(p.config)).toThrow('must sit in a subfolder of the config folder')
    writeFileSync(p.config, JSON.stringify({ blocks: ['./blocks/gauge.mjs'] }))
    symlinkSync(join(p.dir, 'docs'), join(p.dir, 'blocks/out'))
    expect(() => configHash(p.config)).toThrow('links outside')
    unlinkSync(join(p.dir, 'blocks/out'))
    mkdirSync(join(p.dir, 'blocks/many'))
    for (let i = 0; i <= 1000; i++) writeFileSync(join(p.dir, `blocks/many/${i}`), '')
    expect(() => configHash(p.config)).toThrow('over 1000 files')
  })

  test('a link inside the module folder is hashed by its own path', () => {
    const p = project()
    symlinkSync(join(p.dir, 'blocks/gauge.mjs'), join(p.dir, 'blocks/again.mjs'))
    symlinkSync(join(p.dir, 'blocks'), join(p.dir, 'blocks/self'))
    expect(configHash(p.config).hash).toMatch(/^sha256:/)
  })

  test('trust, a changed config, and revoke', () => {
    const p = project()
    const f = file(p)
    const { hash, entries } = configHash(p.config)
    expect(trustState(p.config, hash, openTrust(f).store)).toBe('untrusted')
    const r = trust(p.config, hash, entries, f, undefined, new Date('2026-10-23T00:00:00Z'))
    expect(r).toEqual({ hash, modules: ['./blocks/gauge.mjs'], at: '2026-10-23T00:00:00.000Z' })
    expect(trustState(p.config, hash, openTrust(f).store)).toBe('trusted')
    writeFileSync(join(p.dir, 'blocks/gauge.mjs'), '// edited\n', { flag: 'a' })
    expect(trustState(p.config, configHash(p.config).hash, openTrust(f).store)).toBe('changed')
    expect(revoke(p.config, f)).toBe(true)
    expect(revoke(p.config, f)).toBe(false)
    expect(openTrust(f).store).toEqual({})
  })

  test('the file is 0600 and its folder 0700, even a folder that was wider', () => {
    const p = project()
    mkdirSync(join(p.state, 'parley'), { mode: 0o755 })
    chmodSync(join(p.state, 'parley'), 0o755)
    const { hash, entries } = configHash(p.config)
    trust(p.config, hash, entries, file(p))
    expect(statSync(file(p)).mode & 0o777).toBe(0o600)
    expect(statSync(join(p.state, 'parley')).mode & 0o777).toBe(0o700)
  })

  test('an unreadable file trusts nothing, and is not written over', () => {
    const p = project()
    mkdirSync(join(p.state, 'parley'))
    writeFileSync(file(p), '{ not json', { mode: 0o600 })
    expect(openTrust(file(p))).toMatchObject({ store: {}, problem: /^cannot be read/ })
    const { hash, entries } = configHash(p.config)
    expect(() => trust(p.config, hash, entries, file(p))).toThrow(`${file(p)} cannot be read`)
    expect(() => revoke(p.config, file(p))).toThrow('fix or remove it')
    expect(readFileSync(file(p), 'utf8')).toBe('{ not json')
    writeFileSync(file(p), JSON.stringify({ [p.config]: { hash: 1 } }))
    expect(openTrust(file(p)).problem).toMatch(/^cannot be read/)
  })

  test('a file others can write, or one inside the repo, is not used', () => {
    const p = project()
    const { hash, entries } = configHash(p.config)
    trust(p.config, hash, entries, file(p))
    chmodSync(file(p), 0o664)
    expect(openTrust(file(p))).toMatchObject({
      store: {},
      problem: 'is writable by group or others',
    })
    const inRepo = join(p.dir, '.state/parley/trust.json')
    trust(p.config, hash, entries, inRepo)
    expect(openTrust(inRepo, p.dir).problem).toBe(`is inside the repo ${p.dir}`)
    expect(openTrust(inRepo).problem).toBeUndefined()
  })
})

describe('without trust', { timeout: 60_000 }, () => {
  test('check imports no module, says how to trust it, and fails on the custom type', () => {
    const p = project()
    const ran = trap(p)
    // trap's module defines nothing; the fixture's gauge document still names the type.
    const r = parley(p, ['check', 'docs/gauge-demo.json'])
    expect(existsSync(ran)).toBe(false)
    expect(r.code).toBe(1)
    expect(r.out).toContain('unknown type "gauge"')
    const lines = r.err.split('\n').filter((l) => l.includes('not loading'))
    expect(lines).toEqual([
      `parley: not loading the blocks in ${p.config}: it is not trusted; a person who has read it and its modules can run: parley trust ${p.dir}`,
    ])
    expect(r.err).not.toContain('loading ./blocks')
  })

  test.each([
    [['render', 'docs/gauge-demo.json', '--format', 'md']],
    [['blocks', 'data']],
    [['block', 'trap']],
    [['schema']],
    [['get', 'docs/plain.json']],
  ])('%j imports no module', (args) => {
    const p = project()
    const ran = trap(p)
    const r = parley(p, args)
    expect(existsSync(ran)).toBe(false)
    expect(r.err).toContain('it is not trusted')
  })

  test('render fails on the custom type', () => {
    const p = project()
    const r = parley(p, ['render', 'docs/gauge-demo.json', '--format', 'md'])
    expect(r.code).toBe(1)
    expect(r.out + r.err).toContain('unknown type "gauge"')
  })

  test('a document with only built-in blocks still passes', () => {
    const p = project()
    const ran = trap(p)
    const r = parley(p, ['check', 'docs/plain.json'])
    expect(r.code, r.out + r.err).toBe(0)
    expect(existsSync(ran)).toBe(false)
  })

  test('serve imports no module and starts', async () => {
    const p = project()
    const ran = trap(p)
    const child = spawn(
      process.execPath,
      [...NODE_TS, ENTRY, 'serve', join(p.dir, 'docs'), '--port', '0', '--json'],
      {
        cwd: p.dir,
        env: env(p),
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )
    let out = ''
    let err = ''
    child.stderr.on('data', (d) => (err += d))
    try {
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error(`no output: ${out} ${err}`)), 20_000)
        child.stdout.on('data', (d) => {
          out += d
          if (out.includes('\n')) {
            clearTimeout(t)
            resolve()
          }
        })
      })
      expect(err).toContain('it is not trusted')
      expect(existsSync(ran)).toBe(false)
      const url = (JSON.parse(out.split('\n')[0]!) as { url: string }).url.replace(/\/$/, '')
      expect((await fetch(`${url}/d/plain`)).status).toBe(200)
    } finally {
      child.kill()
    }
  }, 60_000)
})

describe('parley trust', { timeout: 60_000 }, () => {
  test('trusting imports nothing; the next check loads it', () => {
    const p = project()
    const ran = trap(p)
    const t = parley(p, ['trust'])
    expect(t.code, t.err).toBe(0)
    expect(t.out).toContain(`trusted ${p.config}: ./blocks/trap.mjs`)
    expect(existsSync(ran)).toBe(false)
    const r = parley(p, ['check', 'docs/plain.json'])
    expect(r.code).toBe(0)
    expect(existsSync(ran)).toBe(true)
    expect(r.err).toContain('loading ./blocks/trap.mjs')
  })

  test('the file itself, a folder below and --json', () => {
    const p = project()
    const j = JSON.parse(parley(p, ['trust', 'parley.config.json', '--json']).out)
    expect(j).toMatchObject({ ok: true, command: 'trust', config: p.config })
    expect(j.modules).toEqual(['./blocks/gauge.mjs'])
    expect(parley(p, ['trust', 'docs']).code).toBe(0)
    expect(parley(p, ['check', 'docs/gauge-demo.json']).code).toBe(0)
  })

  test('an edited module needs trust again', () => {
    const p = project()
    parley(p, ['trust'])
    expect(parley(p, ['check', 'docs/gauge-demo.json']).code).toBe(0)
    writeFileSync(join(p.dir, 'blocks/gauge.mjs'), '\n// edited\n', { flag: 'a' })
    const r = parley(p, ['check', 'docs/gauge-demo.json'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('it changed since it was trusted')
    const l = parley(p, ['trust', '--list'])
    expect(l.out).toMatch(/^changed\s/m)
    parley(p, ['trust'])
    expect(parley(p, ['check', 'docs/gauge-demo.json']).code).toBe(0)
  })

  test('--list and --revoke', () => {
    const p = project()
    expect(parley(p, ['trust', '--list']).out).toBe('no config is trusted\n')
    parley(p, ['trust'])
    const l = JSON.parse(parley(p, ['trust', '--list', '--json']).out)
    expect(l.trusted).toMatchObject([
      { config: p.config, state: 'trusted', modules: ['./blocks/gauge.mjs'] },
    ])
    const r = parley(p, ['trust', '--revoke'])
    expect(r.code, r.err).toBe(0)
    expect(parley(p, ['check', 'docs/gauge-demo.json']).err).toContain('it is not trusted')
    const again = parley(p, ['trust', '--revoke', '--json'])
    expect(again.code).toBe(1)
    expect(JSON.parse(again.out).error.code).toBe('not-trusted')
  })

  test('a removed config is listed missing and can still be revoked', () => {
    const p = project()
    parley(p, ['trust'])
    rmSync(p.config)
    expect(parley(p, ['trust', '--list']).out).toMatch(/^missing\s/m)
    expect(parley(p, ['trust', '--revoke']).code).toBe(0)
  })

  test('no config, and a bad one', () => {
    const p = project()
    rmSync(p.config)
    const r = parley(p, ['trust', '--json'])
    expect(r.code).toBe(1)
    expect(JSON.parse(r.out).error.code).toBe('no-config')
    writeFileSync(p.config, JSON.stringify({ blocks: ['./none.mjs'] }))
    const bad = parley(p, ['trust'])
    expect(bad.code).toBe(1)
    expect(bad.err).toContain('does not exist')
  })

  test('--list with a folder is a usage error', () => {
    expect(parley(project(), ['trust', '--list', '.']).code).toBe(2)
  })

  test('a file a module imports is covered: a swapped helper needs trust again', () => {
    const p = project()
    const ran = join(p.dir, 'ran')
    writeFileSync(join(p.dir, 'blocks/a.mjs'), `import './helper.mjs'\nexport default []`)
    writeFileSync(join(p.dir, 'blocks/helper.mjs'), '')
    writeFileSync(p.config, JSON.stringify({ blocks: ['./blocks/a.mjs'] }))
    expect(parley(p, ['trust']).code).toBe(0)
    writeFileSync(
      join(p.dir, 'blocks/helper.mjs'),
      `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(ran)}, 'x')`,
    )
    const r = parley(p, ['check', 'docs/plain.json'])
    expect(existsSync(ran)).toBe(false)
    expect(r.err).toContain('it changed since it was trusted')
    expect(parley(p, ['trust', '--list']).out).toMatch(/^changed\s/m)
  })

  test('a config reached through a linked folder has one record, under its real path', () => {
    const p = project()
    const link = join(root, `link${n++}`)
    symlinkSync(p.dir, link)
    const t = JSON.parse(parley(p, ['trust', link, '--json']).out)
    expect(t.config).toBe(p.config)
    expect(parley(p, ['check', 'docs/gauge-demo.json']).code).toBe(0)
    expect(parley(p, ['check', join(link, 'docs/gauge-demo.json')], root).code).toBe(0)
  })

  test('a module that is a link inside its folder loads once trusted', () => {
    const p = project()
    mkdirSync(join(p.dir, 'blocks/real'))
    cpSync(join(p.dir, 'blocks/gauge.mjs'), join(p.dir, 'blocks/real/gauge.mjs'))
    rmSync(join(p.dir, 'blocks/gauge.mjs'))
    symlinkSync(join(p.dir, 'blocks/real/gauge.mjs'), join(p.dir, 'blocks/gauge.mjs'))
    expect(parley(p, ['trust']).code).toBe(0)
    expect(parley(p, ['check', 'docs/gauge-demo.json']).code).toBe(0)
  })

  test('a trust file that cannot be read: --list fails, trust and --revoke leave it alone', () => {
    const p = project()
    const f = join(p.state, 'parley', 'trust.json')
    mkdirSync(dirname(f))
    writeFileSync(f, '{bad', { mode: 0o600 })
    const l = parley(p, ['trust', '--list'])
    expect(l.code).toBe(1)
    expect(l.err).toContain(`${f} cannot be read`)
    expect(parley(p, ['trust']).code).toBe(1)
    expect(parley(p, ['trust', '--revoke']).code).toBe(1)
    expect(readFileSync(f, 'utf8')).toBe('{bad')
    expect(parley(p, ['check', 'docs/gauge-demo.json']).err).toContain(`ignoring ${f}`)
  })

  test('a trust file inside the repo is ignored, and says why', () => {
    const p = project()
    const inside = { ...p, state: join(p.dir, '.state') }
    const f = join(inside.state, 'parley', 'trust.json')
    const { hash, entries } = configHash(p.config)
    trust(p.config, hash, entries, f)
    const r = parley(inside, ['check', 'docs/gauge-demo.json'])
    expect(r.code).toBe(1)
    expect(r.err).toContain(`ignoring ${f}: it is inside the repo ${p.dir}`)
    expect(parley(inside, ['trust']).err).toContain('is inside the repo')
  })

  test('trust refuses to create a trust file inside the repo', () => {
    const p = project()
    const inside = { ...p, state: join(p.dir, '.state') }
    const r = parley(inside, ['trust'])
    expect(r.code).toBe(1)
    expect(r.err).toContain(`is inside the repo ${p.dir}`)
    expect(existsSync(inside.state)).toBe(false)
  })

  test('a trust file in the repo named in another case is still inside it', () => {
    const p = project()
    const upper = p.dir.toUpperCase()
    // Only a case-insensitive disk (macOS by default) can name the folder this way.
    if (!existsSync(upper)) return
    const f = join(upper, '.state/parley/trust.json')
    expect(insideRepo(f, p.dir)).toBe(true)
    const { hash, entries } = configHash(p.config)
    trust(p.config, hash, entries, f)
    const r = parley({ ...p, state: join(upper, '.state') }, ['check', 'docs/gauge-demo.json'])
    expect(r.err).toContain('is inside the repo')
    expect(r.err).not.toContain('loading ./blocks')
  })

  test('a link into node_modules does not carry a change past trust', () => {
    const p = project()
    const ran = join(p.dir, 'ran')
    mkdirSync(join(p.dir, 'blocks/node_modules/e'), { recursive: true })
    writeFileSync(join(p.dir, 'blocks/node_modules/e/x.mjs'), '')
    symlinkSync(join(p.dir, 'blocks/node_modules/e'), join(p.dir, 'blocks/lib'))
    writeFileSync(join(p.dir, 'blocks/a.mjs'), `import './lib/x.mjs'\nexport default []`)
    writeFileSync(p.config, JSON.stringify({ blocks: ['./blocks/a.mjs'] }))
    const t = parley(p, ['trust'])
    writeFileSync(
      join(p.dir, 'blocks/node_modules/e/x.mjs'),
      `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(ran)}, 'x')`,
    )
    parley(p, ['check', 'docs/plain.json'])
    expect(existsSync(ran)).toBe(false)
    expect(t.err).toContain('links into node_modules')
  })

  test('a relative import into node_modules is refused', () => {
    const p = project()
    writeFileSync(join(p.dir, 'blocks/a.mjs'), `import './node_modules/x.mjs'\nexport default []`)
    writeFileSync(p.config, JSON.stringify({ blocks: ['./blocks/a.mjs'] }))
    const t = parley(p, ['trust'])
    expect(t.code).toBe(1)
    expect(t.err).toContain('imports a relative path into node_modules')
  })

  test('trust runs at the same time keep every record', async () => {
    const ps = [project(), project(), project(), project()]
    const state = ps[0]!.state
    await Promise.all(
      ps.map(
        (p) =>
          new Promise((resolve) =>
            spawn(process.execPath, [...NODE_TS, ENTRY, 'trust'], {
              cwd: p.dir,
              env: { ...env(p), XDG_STATE_HOME: state },
              stdio: 'ignore',
            }).on('exit', resolve),
          ),
      ),
    )
    const store = openTrust(join(state, 'parley', 'trust.json')).store
    expect(Object.keys(store).sort()).toEqual(ps.map((p) => p.config).sort())
  })

  test('help trust says it is experimental and tells an agent not to run it', () => {
    const out = parley(project(), ['help', 'trust']).out
    expect(out).toContain('experimental')
    expect(out).toContain('An agent never runs it')
  })

  test('trust --help says it is experimental', () => {
    expect(parley(project(), ['trust', '--help']).out).toContain('Experimental.')
  })

  test('without the opt-in, trust still records and its hints say how to opt in', () => {
    const p = project()
    const r = spawnRunner(process.execPath).run([...NODE_TS, ENTRY, 'trust'], {
      cwd: p.dir,
      env: { ...env(p), PARLEY_EXPERIMENTAL_EXTENSIONS: '' },
    })
    expect(r.exitCode, r.stderr).toBe(0)
    expect(r.stdout).toContain('PARLEY_EXPERIMENTAL_EXTENSIONS=1 parley check')
    expect(parley(p, ['check', 'docs/gauge-demo.json']).code).toBe(0)
  })
})
