import type { Block } from '../blocks/types.js';
import type { DocMeta, Question, Section } from './doc.js';
import { type FileAt } from './excerpt.js';
import type { Page, PlacedQuestion } from './shell.js';
export interface ParleyDoc extends DocMeta {
    blocks: Block[];
}
export interface RenderOptions {
    /** Replaces the document's `storybook` for stories that name none of their own (`serve --storybook`). */
    storybook?: string | undefined;
    /** When the document file was last written; the header shows it. A static page has none. */
    updated?: Date | undefined;
    /** Reads a repo file at a commit, so a step's source shows its lines. No reader, no excerpts. */
    fileAt?: FileAt | undefined;
    /** The server's program file and whether a newer build replaced it on disk; About shows them. */
    server?: Page['server'];
    /** The answers file as parsed, embedded for a static copy to show; a served page has none. */
    answers?: unknown;
    /**
     * The page has no server, wherever it is opened (a page the browser library renders): it never
     * calls one, keeps the answers in the browser, and Export gives them as the answers file.
     */
    static?: boolean | undefined;
}
export declare function compose(source: ParleyDoc, links?: Page['links'], opts?: RenderOptions): Page;
/**
 * Where each question is linked from, in reading order: a question block's questions in the
 * centre at the block's position; a document question with `about` from that item's Threads
 * section; the rest from nowhere but the Questions tab and the meter. Every form is in the
 * Questions tab. `section` is the item the contents tree counts the question under.
 */
export declare function placeQuestions(doc: ParleyDoc, nav: Section[], within?: Record<string, string>): PlacedQuestion[];
export declare function renderDoc(doc: ParleyDoc, links?: Page['links'], opts?: RenderOptions): string;
/** The kinds of question, and its statuses. */
export declare const QUESTION_KINDS: readonly ["single", "multi", "text"];
export declare const QUESTION_STATUSES: readonly ["open", "closed"];
/** A document's own fields. Its questions and blocks are checked one by one, below. */
export declare const DOC: {
    id: "string";
    title: "string";
    'summary?': "string";
    created: "string";
    'author?': {
        shape: {
            'agent?': "string";
            'session?': "string";
        };
    };
    'repo?': {
        shape: {
            remote: "string";
            commit: "string";
        };
    };
    'questions?': {
        list: "object";
    };
    'revision?': "number";
    'storybook?': "string";
    'storybookStart?': "string";
    'keep?': "boolean";
    blocks: {
        list: "object";
    };
};
/** The fields every block has, beside its type's own `shape`. */
export declare const BLOCK: {
    id: "string";
    type: "string";
    'title?': "string";
    'source?': "any";
};
/** An id a CLI address or a page link cannot name reliably: whitespace, or one of `# [ ] : =`. */
export declare const AWKWARD_ID: RegExp;
export interface Report {
    errors: string[];
    warnings: string[];
}
/** A block's report, and whether its shape matched (so its ids and questions can be read). */
export interface BlockReport extends Report {
    shaped: boolean;
}
/**
 * One block's problems: its shape first, then, once the shape matches, the block's own `check`,
 * then a render to HTML and markdown, so a block that passes always draws. `at` is the block's place
 * in the document, which starts every message.
 */
export declare function checkBlock(b: Block, doc?: DocMeta, at?: string, draw?: boolean): BlockReport;
/** The errors `inspectDoc` finds. */
export declare function checkDoc(doc: ParleyDoc, fileStem?: string): string[];
export interface Located {
    q: Question;
    /** The question's place in the document: `questions[0] (id q1)`. */
    at: string;
}
/** Every question that is an object, with its place: the document's own, then each question block's. */
export declare function locatedQuestions(doc: unknown): Located[];
/**
 * Everything `check` finds in a document short of the disk: errors, which fail it, and warnings,
 * which do not. Never throws, whatever the JSON holds; a document with no errors renders.
 */
export declare function inspectDoc(doc: unknown, fileStem?: string): Report;
/**
 * A question whose `about` names an item with no Threads section of its own (a block with
 * several sections, a plan phase) has no link beside that item. Say so, and name
 * the sections of that block it could hang on instead.
 */
export declare function placementWarnings(doc: ParleyDoc, page: Page, located?: Located[]): string[];
/**
 * Every id `check` holds unique for one block whose shape matches: its sections, nodes, titled
 * inner nodes and questions. Undefined for an unknown type or a block that cannot be drawn.
 */
export declare function itemIds(b: Block, doc: ParleyDoc): Set<string> | undefined;
/**
 * Problems that do not stop the page: a recommendation written into a title, where the page cannot
 * drop it once the question closes (it belongs in `recommended`), and a resolution on an open
 * question, which the page does not show.
 */
export declare function warnDoc(doc: ParleyDoc): string[];
