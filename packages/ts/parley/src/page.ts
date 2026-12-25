/**
 * `@osdlc/parley/page` — the front end without the server: check a document, render it as one
 * self-contained review page (or markdown), and read and edit documents and answers. Runs in a
 * browser as well as under node: the published `page.js` is built for the browser, with no Node
 * import. A page rendered with `{ static: true }` keeps its answers in the browser and exports them
 * as the answers file.
 */
export type { ParleyDoc, RenderOptions } from './lib/compose.ts'
export type { Page } from './lib/shell.ts'
export { checkDoc, compose, renderDoc } from './lib/compose.ts'
export { renderMarkdown } from './lib/markdown.ts'
export type { MarkdownOptions } from './lib/markdown.ts'
export { applyOps } from './lib/edit.ts'
export type { Applied, OpResult } from './lib/edit.ts'
export { indexItems } from './lib/items.ts'
export type { DocOp, Item, ItemIndex } from './lib/items.ts'
export type {
  Answers,
  Choice,
  Comment,
  DocMeta,
  Message,
  Option,
  Question,
  Repo,
  Source,
} from './lib/doc.ts'
export { emptyAnswers, escapeHtml } from './lib/doc.ts'
export { addReply, allQuestions, digest, sentItems } from './lib/answers.ts'
export type { PendingThread } from './lib/answers.ts'
export type { Block } from './blocks/types.ts'
export { BLOCKS, blockModule, defineBlock, registerBlock } from './blocks/index.ts'
export type { BlockDef, BlockModule, BlockNotes, RenderContext } from './blocks/index.ts'
