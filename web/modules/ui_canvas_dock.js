/**
 * The place for AMB's bars at the canvas's bottom edge, one over the other: the saves (ui_snapshot_bar.js) and,
 * over them, what to do with a changed workflow (ui_canvas_save_back.js). Inside the canvas's panel: it centers
 * on the canvas and leaves the panel under it, the logs, uncovered.
 */

import { el } from './ui_dom.js';

let dock = null;

export function canvasDock() {
    dock ||= el('div', 'anomalous-canvas-dock');
    const home = document.querySelector('.graph-canvas-panel') || document.body;
    if (dock.parentElement !== home) home.append(dock);
    return dock;
}
