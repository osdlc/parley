import { randomBytes } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

/**
 * The crop of a region comment: a small PNG the page saves beside the documents, so the agent can
 * see what was marked without rendering the file again. The server builds the path; the page only
 * sends the bytes.
 */

/** The longest side the page draws, in pixels. The server refuses anything larger. */
export const CROP_MAX_SIDE = 512
/** The most crops one document keeps; a further one is refused. */
export const CROP_MAX_PER_DOC = 200
/** An upload with no comment yet is kept this long before a sweep may remove it. */
export const CROP_GRACE_MS = 10 * 60 * 1000
/** The largest upload, in bytes. A 512 px PNG of a screenshot is well under this. */
export const CROP_MAX_BYTES = 512 * 1024

const MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
/** The form of an id the page makes: `c` and 24 hex digits. Nothing else may name a crop. */
const COMMENT_ID = /^c[0-9a-f]{24}$/

/** A comment id in the page-made form, so it is safe inside a file name. */
export const isCommentId = (id: string): boolean => COMMENT_ID.test(id)

/** The folder `x/crops/<doc>/` holds only crops: author images never go there (`check` refuses the path). */
export const cropFolder = (doc: string): string => `x/crops/${doc}`

/** Where a crop sits, relative to the folder of documents. Only the server builds this. */
export const cropPath = (doc: string, comment: string): string =>
  `${cropFolder(doc)}/${comment}.png`

/** Whether `path` is a crop path for this comment, the one value a comment's `crop` may hold. */
export const isCropPath = (path: unknown, doc: string, comment: string): boolean =>
  isCommentId(comment) && path === cropPath(doc, comment)

/**
 * What is wrong with an upload as a crop, or undefined when it looks like a PNG with sides of 1 to
 * `CROP_MAX_SIDE` pixels and at most `CROP_MAX_BYTES` bytes. Reads the signature, the header chunk
 * and the closing chunk only: it does not decode the image or check CRCs. The file is served with
 * `nosniff` and a sandbox, so the check is for size and shape, not a safety proof.
 */
export function cropProblem(b: Uint8Array): string | undefined {
  if (b.length > CROP_MAX_BYTES) return `the crop is over ${CROP_MAX_BYTES} bytes`
  // 8 signature + 25 IHDR chunk + 12 IEND chunk
  if (b.length < 45 || MAGIC.some((m, i) => b[i] !== m)) return 'not a PNG'
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const type = (at: number) => String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!)
  if (v.getUint32(8) !== 13 || type(12) !== 'IHDR') return 'not a PNG: no header chunk'
  const w = v.getUint32(16)
  const h = v.getUint32(20)
  if (!(w >= 1 && h >= 1)) return 'the crop has no size'
  if (w > CROP_MAX_SIDE || h > CROP_MAX_SIDE)
    return `the crop is ${w}x${h}; the longest side is at most ${CROP_MAX_SIDE} pixels`
  if (v.getUint32(b.length - 12) !== 0 || type(b.length - 8) !== 'IEND')
    return 'not a whole PNG: no closing chunk'
  return undefined
}

export class CropLimitError extends Error {}

/** Writes a checked crop under `dir` by temp file and rename; returns its path from `dir`. */
export function writeCrop(dir: string, doc: string, comment: string, bytes: Uint8Array): string {
  const rel = cropPath(doc, comment)
  const file = join(dir, rel)
  const folder = join(dir, cropFolder(doc))
  if (
    !existsSync(file) &&
    existsSync(folder) &&
    readdirSync(folder).filter((f) => f.endsWith('.png')).length >= CROP_MAX_PER_DOC
  )
    throw new CropLimitError(`this document already has ${CROP_MAX_PER_DOC} crops`)
  mkdirSync(folder, { recursive: true })
  const temp = `${file}.${randomBytes(6).toString('hex')}.tmp`
  writeFileSync(temp, bytes)
  renameSync(temp, file)
  return rel
}

/** Removes the crop of a deleted comment. */
export function removeCrop(dir: string, doc: string, comment: string): void {
  if (isCommentId(comment)) rmSync(join(dir, cropPath(doc, comment)), { force: true })
}

/**
 * Removes a document's crops that no comment names and that are older than the grace period (an
 * upload comes just before its comment is saved). `keep` is the ids of the saved comments.
 */
export function sweepCrops(dir: string, doc: string, keep: Set<string>, now = Date.now()): void {
  const folder = join(dir, cropFolder(doc))
  if (!existsSync(folder)) return
  for (const f of readdirSync(folder)) {
    const id = f.replace(/\.png$/, '')
    if (keep.has(id) && f.endsWith('.png')) continue
    const file = join(folder, f)
    try {
      if (now - statSync(file).mtimeMs > CROP_GRACE_MS) rmSync(file, { force: true })
    } catch {
      /* gone already */
    }
  }
}
