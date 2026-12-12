/**
 * `@osdlc/parley/page` — the front end without the server: check a document, render it as one
 * self-contained review page (or markdown), and read and edit documents and answers. Runs in a
 * browser as well as under node: the published `page.js` is built for the browser, with no Node
 * import. A page rendered with `{ static: true }` keeps its answers in the browser and exports them
 * as the answers file.
 */
export type { ParleyDoc, RenderOptions } from './lib/compose.js';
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
