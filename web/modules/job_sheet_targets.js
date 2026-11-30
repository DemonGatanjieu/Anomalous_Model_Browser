/**
 * The canvas's text boxes a job sheet can write its frames into (job_sheet_frames.js): every prompt box of an
 * active node on the canvas's top level (a run fills those, mcp_fill.js), with its role (positive, negative, both,
 * '' when nothing tells), its node's title and what it holds now. Reads the graph; no DOM.
 */

import { promptBoxes } from './prompt_boxes.js';

const off = node => node.mode === 2 || node.mode === 4;

/** [{key, node, name, role, title, text}] of `graph`'s prompt boxes, in the canvas's order. */
export function sheetBoxes(graph) {
    return (graph?._nodes || []).filter(node => !off(node)).flatMap(node => promptBoxes(node).map(box => ({
        key: `${node.id}:${box.name}`,
        node: String(node.id),
        name: box.name,
        role: box.role,
        title: String(node.title || node.type || ''),
        text: String(box.widget?.value ?? ''),
    })));
}

/** The boxes split as a sheet needs them: {boxes, positives, negatives}. */
export function sheetTargets(graph) {
    const boxes = sheetBoxes(graph);
    return {
        boxes,
        positives: boxes.filter(box => box.role === 'positive' || box.role === 'both'),
        negatives: boxes.filter(box => box.role === 'negative'),
    };
}
