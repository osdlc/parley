/**
 * Boxes the agent marks on a figure or on a shot in a `story` block, and the reader of the boxes
 * reviewers draw (`fragmentBox`). Each agent box is a node `<owner id>.<region id>`. The server
 * draws the boxes over the image, so they need no script; the owner's details list them, and a
 * comment on one goes through the usual node comment flow.
 */
import type { Region } from './doc.js';
export declare const REGION: {
    id: "string";
    title: "string";
    box: {
        shape: {
            x: "number";
            y: "number";
            w: "number";
            h: "number";
        };
    };
    'detail?': "string";
};
/** A reviewer's box as fractions of the image, with the PDF page when it is on one. */
export interface FragmentBox {
    x: number;
    y: number;
    w: number;
    h: number;
    page?: number;
}
/**
 * The box in a region comment's FragmentSelector (`[page=N&]xywh=percent:x,y,w,h`), as fractions
 * rounded to 4 places; undefined when the value is not one or the box is not inside the image.
 */
export declare function fragmentBox(value: unknown): FragmentBox | undefined;
/** A box as the agent reads it: `x 0.1 y 0.2 w 0.3 h 0.4`, after the page when there is one. */
export declare const boxText: (b: FragmentBox) => string;
/** The comment node of a region. */
export declare const regionNode: (owner: string, region: Region) => string;
/** The regions of a block or shot, or none when the field is missing or not a list of objects. */
export declare function regionsOf(v: unknown): Region[];
/** Problems in one region list. Runs after the shape check, so every field has its type. */
export declare function checkRegions(regions: unknown, at: string): string[];
/** The node ids of a region list, each once. */
export declare function regionNodeIds(owner: string, regions: unknown): string[];
/** The boxes, drawn over the image: a layer to put beside the `<img>` inside a `position: relative` box. */
export declare function regionLayer(owner: string, regions: unknown): string;
/** The details-pane list of regions: one row per box, selectable like the box. */
export declare function regionRows(owner: string, regions: unknown): string;
/** Titles for the region nodes, and the section that lists each. */
export declare function regionTitles(owner: string, regions: unknown, section: string): {
    titles: Record<string, string>;
    within: Record<string, string>;
};
/** The regions as markdown bullets. */
export declare function regionsMarkdown(owner: string, regions: unknown, pad?: string): string[];
/** The page CSS: boxes faint at rest, labelled and strong on hover, focus or selection. */
export declare const REGION_CSS = "/* image regions: faint boxes over a figure; the label shows on hover, focus and selection */\n.fig-stage { position: relative; display: block; width: fit-content; max-width: 100%; }\n.rg-layer { position: absolute; inset: 0; pointer-events: none; }\n.rg { position: absolute; box-sizing: border-box; pointer-events: auto; cursor: pointer; border: 1.5px solid var(--accent); box-shadow: 0 0 0 1px rgba(255,255,255,.85), 0 0 0 2px rgba(0,0,0,.45); border-radius: 3px; background: transparent; transition: background .12s, border-color .12s; }\n.rg::after { content: attr(data-n) \" \u00B7 \" attr(data-title); position: absolute; left: -1.5px; bottom: 100%; margin-bottom: 2px; max-width: 28ch; padding: 1px 6px; border-radius: 4px; background: var(--accent-fill); color: #fff; font: 600 11px/16px var(--sans); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: 0; pointer-events: none; transition: opacity .12s; }\n.rg:hover, .rg:focus-visible, .rg.on { border-color: var(--accent); background: var(--accent-soft); outline: none; }\n.rg:hover::after, .rg:focus-visible::after, .rg.on::after { opacity: 1; }\n.rg:focus-visible { box-shadow: 0 0 0 1px #fff, 0 0 0 3px var(--accent), 0 0 0 4px rgba(0,0,0,.5); }\n.rg-table th { width: 1.6em; color: var(--muted); font-weight: 600; text-transform: none; letter-spacing: 0; }\n.rg-table td p { margin: 2px 0 0; }\n.lightbox .fig-stage { width: max-content; max-width: none; }\n";
