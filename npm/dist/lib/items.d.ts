/**
 * Item ids: every addressable item in a document, where it sits, and how an address resolves.
 *
 * The document, each block, each question and each item a block holds (a step, a column, a phase)
 * has an id `check` keeps unique. Derived ids join a parent id and a name with `.`: a schema column
 * `<table id>.<column name>`, a tradeoffs option column `<block id>.<option id>`, a table cell
 * `<row id>.<column id>`. An address is matched as a whole string, never split on dots, since
 * authored ids hold dots too. Where one string
 * holds an item and a field path, the longest prefix that is an item id wins and the rest, after a
 * `.`, is the field path (`orders.status.purpose`). A field path is keys joined by `.`, where
 * `[x]` picks a list entry by id, or by number when the entries have no id (`options[db].title`).
 * A data row's cell (lib/data.ts) is an item `<row id>.<column id>` at `cells.<column id>`, whether
 * the row holds a value there or not; a bare value reads as `{ value }`.
 * Across documents an address is `<doc id>#<item id>`, as in the page link.
 *
 * Pure: no file or process work. The edit ops (`doc.set`, `doc.add`, `doc.move`, `doc.del`) are
 * typed here and act on the paths this module finds.
 */
import type { ParleyDoc } from './compose.js';
/** A step in a JSON path: an object key or a list index. */
export type Step = string | number;
export interface Item {
    id: string;
    /** `document`, `block`, `question`, or the singular of the list it sits in (`step`, `column`). */
    kind: string;
    /** The block type, on a block. */
    type?: string;
    /** The id of the block it sits in (a block's own id); none for the document and its questions. */
    block?: string;
    /** The id of the item that holds it; none for the document. */
    parent?: string;
    /** Where its object sits, from the document root. A list entry's path ends in its index. */
    path: Step[];
    /** An id the block makes up with no object of its own (a tradeoffs option column); `path` is the block's. */
    derived?: true;
}
export interface ItemIndex {
    doc: ParleyDoc;
    /** In document order: the document, then each block and what it holds, then the document's questions. */
    items: Item[];
    byId: Map<string, Item>;
    /** Parent id to the items it holds, in document order. */
    children: Map<string, Item[]>;
}
/** `blocks[1].steps[2]`: a path as text. */
export declare function pathText(path: readonly Step[]): string;
/** The value at `path` under `root`, or undefined. */
export declare function valueAt(root: unknown, path: readonly Step[]): unknown;
/** `steps` to `step`, `entries` to `entry`, `matches` to `match`; `status` stays. */
export declare function singular(key: string): string;
/** Every item in `doc`, with its kind, parent and path. Never throws, whatever the JSON holds. */
export declare function indexItems(doc: unknown): ItemIndex;
/** One step of a field path: a key, and the list entries it picks, in order. */
export interface FieldStep {
    key: string;
    picks: string[];
}
/** `options[db].title` as steps, or a message saying what is wrong with it. */
export declare function parseFieldPath(text: string): FieldStep[] | string;
export type FieldResult = {
    ok: true;
    path: Step[];
    value: unknown;
} | {
    ok: false;
    message: string;
};
/** The value a field path names under `root`, and its path from `root`. */
export declare function fieldAt(root: unknown, steps: readonly FieldStep[]): FieldResult;
/** `review#filter` to doc `review`, address `filter`; with no `#`, no doc. */
export declare function splitAddress(text: string): {
    doc?: string;
    address: string;
};
export type Resolved = {
    ok: true;
    item: Item;
    field?: string;
} | {
    ok: false;
    message: string;
    candidates: string[];
};
/**
 * An address in the document: an item id, or an item id, `.` and a field path. The whole string as
 * an id wins; else the longest prefix before a `.` that is an id. An address that ends in `.` after
 * an id fails. The field path is not looked up
 * here: `fieldAt` does that against the item's value.
 */
export declare function resolve(index: ItemIndex, address: string): Resolved;
/** The items whose parent is `id`, in document order. */
export declare function childrenOf(index: ItemIndex, id: string): Item[];
/** The items beside `item` in the same list of the same parent, before and after it, nearest first. */
export declare function siblingsOf(index: ItemIndex, item: Item): {
    before: Item[];
    after: Item[];
};
/**
 * One edit on one item, as the share service's op envelope carries it in lane `doc`. `item` is the
 * item's id; `path` a field path inside it; `parent` and `list` where `doc.add` puts a new entry,
 * `after` and `before` an item beside it.
 */
export type DocOp = {
    kind: 'doc.set';
    item: string;
    path: string;
    value: unknown;
} | {
    kind: 'doc.add';
    item: string;
    parent: string;
    list?: string;
    after?: string;
    before?: string;
    value: Record<string, unknown>;
} | {
    kind: 'doc.move';
    item: string;
    after?: string;
    before?: string;
    parent?: string;
} | {
    kind: 'doc.del';
    item: string;
};
