/**
 * `@osdlc/parley` — typed review documents composed into one page, and the answers file the
 * reviewer writes and the agent reads back. The `parley` CLI (`src/cli.ts`) is the usual way in;
 * these are the same operations as a library.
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
export { createHandler, startServer } from './commands/serve.ts'
export type { Handler, HandlerOptions, ServeOptions, Server } from './commands/serve.ts'
export { main } from './cli.ts'
export type { CliContext } from './cli.ts'
