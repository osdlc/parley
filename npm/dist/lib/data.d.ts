import type { Node } from './doc.js';
export declare const KINDS: readonly ["text", "number", "percent", "duration", "bytes", "delta", "version", "date", "link", "code", "state"];
export type Kind = (typeof KINDS)[number];
export declare const TONES: readonly ["ok", "warn", "bad", "skip"];
export type Tone = (typeof TONES)[number];
export declare const BETTER: readonly ["higher", "lower", "none"];
export declare const ORDERS: readonly ["asc", "desc"];
/** The units a `duration` and a `bytes` column take; the first is the default. */
export declare const UNITS: Partial<Record<Kind, readonly string[]>>;
/** Words a `state` column takes with no `states` map. */
export declare const STATE_WORDS: Record<string, Tone>;
export interface DataColumn {
    /** Keys the cells. No dot: a cell's id is `<row id>.<column id>`. */
    id: string;
    title: string;
    /** Default text. */
    kind?: Kind;
    /** A number's unit; for duration and bytes the unit the values are in. */
    unit?: string;
    /** For a delta: which way is better. Default none. */
    better?: (typeof BETTER)[number];
}
export type CellValue = string | number;
export interface DataCell {
    value: CellValue;
    href?: string;
    note?: string;
}
export interface DataRow extends Node {
    title?: string;
    cells: Record<string, CellValue | DataCell>;
    detail?: string;
    href?: string;
}
export interface DataSort {
    column: string;
    order?: (typeof ORDERS)[number];
}
/** The data fields a block carries. */
export interface DataSet {
    columns: DataColumn[];
    rows: DataRow[];
    /** Tones for the words in state columns, beside `STATE_WORDS`. */
    states?: Record<string, Tone>;
    sort?: DataSort;
}
export declare const CELL: {
    value: "scalar";
    'href?': "string";
    'note?': "string";
};
/** The data fields a block must carry. */
export declare const DATA_SHAPE: {
    'states?': {
        readonly record: "string";
    };
    'sort?': {
        readonly shape: {
            column: "string";
            'order?': "string";
        };
    };
    columns: {
        readonly list: {
            readonly shape: {
                id: "string";
                title: "string";
                'kind?': "string";
                'unit?': "string";
                'better?': "string";
            };
        };
    };
    rows: {
        readonly list: {
            readonly shape: {
                'title?': "string";
                cells: {
                    record: {
                        either: ["scalar", {
                            shape: {
                                value: "scalar";
                                'href?': "string";
                                'note?': "string";
                            };
                        }];
                    };
                };
                'detail?': "string";
                'href?': "string";
                id: "string";
                'source?': "any";
            };
        };
    };
};
/** The same fields for a block that may take its data from another block (a chart's `data`). */
export declare const DATA_SHAPE_OPTIONAL: {
    'states?': {
        readonly record: "string";
    };
    'sort?': {
        readonly shape: {
            column: "string";
            'order?': "string";
        };
    };
    'columns?': {
        readonly list: {
            readonly shape: {
                id: "string";
                title: "string";
                'kind?': "string";
                'unit?': "string";
                'better?': "string";
            };
        };
    };
    'rows?': {
        readonly list: {
            readonly shape: {
                'title?': "string";
                cells: {
                    record: {
                        either: ["scalar", {
                            shape: {
                                value: "scalar";
                                'href?': "string";
                                'note?': "string";
                            };
                        }];
                    };
                };
                'detail?': "string";
                'href?': "string";
                id: "string";
                'source?': "any";
            };
        };
    };
};
export declare const kindOf: (c: DataColumn) => Kind;
/** Kinds whose values are numbers, shown right-aligned. */
export declare const numeric: (k: Kind) => boolean;
/** The cell of `row` in column `col` as an object, or undefined when it is empty. */
export declare function cellOf(row: Pick<Partial<DataRow>, 'cells'>, col: string): DataCell | undefined;
export declare const finite: (n: unknown) => n is number;
/** The finite number a row holds in column `col`, or undefined. */
export declare function numberAt(row: Pick<Partial<DataRow>, 'cells'>, col: string): number | undefined;
/** The tone of a state word: the block's `states` first, then `STATE_WORDS`. */
export declare function toneOf(word: unknown, states?: Record<string, Tone>): Tone | undefined;
/** The most decimal places `toFixed` and `toLocaleString` take. */
export declare const MAX_PLACES = 100;
/** Decimal places that keep every significant digit as written: 1e-7 has 7, 1.25 has 2. */
export declare function decimals(n: number): number;
/**
 * A number as written, with thousands separators and a true minus sign. One below 1e-6 or at or
 * above 1e21 in size shows in exponent form (`2e-25`, `1.2e21`), as `String(n)` switches there, so
 * a cell never holds a long run of zeros.
 */
export declare function numberShown(n: number, places?: number): string;
export declare const withUnit: (text: string, unit: string | undefined) => string;
/** A signed number: `+1.2`, `−3`, `0`. */
export declare const signed: (n: number, places?: number) => string;
/** A difference in a `%` quantity is in percentage points, so it is not read as the relative change. */
export declare const diffUnit: (unit: string | undefined) => string | undefined;
export interface Delta {
    /** `+1.2 s`, `−3 pp`, `no change`. */
    text: string;
    way: 'better' | 'worse' | 'none';
    tone: Tone;
}
/** A change: its signed text and whether it went the better way. The wrong way warns. */
export declare function delta(col: DataColumn, n: number): Delta;
/** A cell's value as text for its column's kind: no markup, no link. Empty is ''. */
export declare function format(col: DataColumn, cell: DataCell | undefined): string;
/**
 * `rows` in `sort` order, else as written. Numbers compare as numbers, state words by tone (bad
 * first), the rest as text; empty cells go last either way, and ties keep the written order.
 */
export declare function sortRows(d: DataSet): DataRow[];
/** The words in a state column with their counts and tones, in the order they first appear. */
export declare function tally(d: DataSet, col: string): {
    word: string;
    n: number;
    tone: Tone;
}[];
/** Every cell id, row by row: `<row id>.<column id>`. */
export declare const cellIds: (d: DataSet) => string[];
/** The row's name: its `title`, else its first column's text, else its id. */
export declare const rowTitle: (d: DataSet, r: DataRow) => string;
/** What the shape cannot say about a data set: column kinds and units, cell values, states, sort. */
export declare function checkData(d: DataSet, at: string, nodes?: boolean): string[];
