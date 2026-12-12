/**
 * `@osdlc/parley` — typed review documents composed into one page, and the answers file the
 * reviewer writes and the agent reads back. The `parley` CLI (`src/cli.ts`) is the usual way in;
 * these are the same operations as a library.
 */
export type { ParleyDoc } from './lib/compose.js';
export { checkDoc, compose, renderDoc } from './lib/compose.js';
export { renderMarkdown } from './lib/markdown.js';
export { applyOps } from './lib/edit.js';
export type { Applied, OpResult } from './lib/edit.js';
export { indexItems } from './lib/items.js';
export type { DocOp, Item, ItemIndex } from './lib/items.js';
export type { Answers, Choice, Comment, DocMeta, Message, Option, Question, Repo, Source, } from './lib/doc.js';
export { emptyAnswers, escapeHtml } from './lib/doc.js';
export { addReply, allQuestions, digest, sentItems } from './lib/answers.js';
export type { PendingThread } from './lib/answers.js';
export type { Block } from './blocks/types.js';
export { BLOCKS, blockModule, defineBlock, registerBlock } from './blocks/index.js';
export type { BlockDef, BlockModule, BlockNotes, RenderContext } from './blocks/index.js';
export { startServer } from './commands/serve.js';
export type { ServeOptions, Server } from './commands/serve.js';
export { main } from './cli.js';
