/**
 * Which saved workflow (card) the open canvas came from, and with which of its presets: marks in the
 * workflow's extra, so they follow it through a reload, another tab and a picture dragged back. "Put on
 * canvas" writes them (ui_recipe_detail.js), as do saving the canvas as a workflow and as a preset
 * (ui_canvas_save_back.js); they are taken out again when the canvas is saved as a workflow
 * (recipe_parser.js withoutSaves). A third mark is what its values were when it was opened (openedAs), so a canvas
 * the user has not touched is not taken for a changed one when its card is saved again elsewhere. A workflow an AI opened carries its card as extra.anomalous_saved
 * (mcp_canvas_edit.js): its file name, with "#preset" after it when it applied one; a picture it opened is no card's.
 */

import { app } from '../../../scripts/app.js';
import { api } from '../../../scripts/api.js';

const CARD_KEY = 'anomalous_card';
const PRESET_KEY = 'anomalous_preset';
const OPENED_KEY = 'anomalous_opened';
const SAVED = 'anomalous-card-saved';

const canvasGraph = () => app.rootGraph || app.graph;
const isFile = value => typeof value === 'string' && /\.json$/i.test(value);

/**
 * Writes `marks` ({ key: value }) into the extra of the open workflow without it counting as a change: the tab's undo
 * states take them too, so nothing asks to be saved and Ctrl+Z does not lose them. They reach the file when the user
 * next saves; ComfyUI's draft of the tab, what a reload brings back, is written on the event sent here.
 */
export function tagCanvas(marks) {
    const graph = canvasGraph();
    if (!graph) return;
    graph.extra = { ...graph.extra, ...marks };
    const tracker = app.extensionManager?.workflow?.activeWorkflow?.changeTracker;
    for (const state of [tracker?.activeState, tracker?.initialState, ...tracker?.undoQueue || [], ...tracker?.redoQueue || []]) {
        if (state) state.extra = { ...state.extra, ...marks };
    }
    if (tracker) api.dispatchCustomEvent?.('graphChanged', tracker.activeState);
}

/** `workflow` (a copy) marked as opened from card `filename`. */
export function markedWithCard(workflow, filename) {
    const copy = structuredClone(workflow);
    if (filename) copy.extra = { ...(copy.extra || {}), [CARD_KEY]: filename };
    return copy;
}

/** Marks the open canvas as card `filename`'s, standing on its preset `preset` ('' for its own values); `opened`: what openedAs says from now on. */
export function markCanvas(filename, preset, opened) {
    if (filename) tagCanvas({ [CARD_KEY]: filename, [PRESET_KEY]: preset, [OPENED_KEY]: opened });
}

/** The values the open canvas was opened with, as save_back_changes.js valuesMark; undefined when never said. */
export const openedAs = () => canvasGraph()?.extra?.[OPENED_KEY];
export const setOpenedAs = values => tagCanvas({ [OPENED_KEY]: values });

/** A saved workflow was written anew, from its page, say: what a canvas is compared with is read again. */
export const cardSaved = () => window.dispatchEvent(new Event(SAVED));
export const onCardSaved = listener => window.addEventListener(SAVED, listener);

/** The saved workflow and the preset (their file names) the open canvas came from: { card, preset }, '' for none. */
export function canvasSource() {
    const extra = canvasGraph()?.extra || {};
    if (isFile(extra[CARD_KEY])) return { card: extra[CARD_KEY], preset: isFile(extra[PRESET_KEY]) ? extra[PRESET_KEY] : '' };
    const [card = '', preset = ''] = typeof extra.anomalous_saved === 'string' ? extra.anomalous_saved.split('#') : [];
    return isFile(card) ? { card, preset: isFile(preset) ? preset : '' } : { card: '', preset: '' };
}

/** The saved workflow (its file name) the open canvas came from, or ''. */
export const sourceCard = () => canvasSource().card;

/** The bar that saves a changed workflow back (ui_canvas_save_back.js) loads with the first canvas that comes from a card. */
export function watchCanvasSource(getBrowser) {
    let stop = null;
    const look = () => {
        if (!sourceCard()) return;
        api.removeEventListener('graphChanged', look);
        stop?.();
        import('./ui_canvas_save_back.js').then(module => module.followCanvas(getBrowser))
            .catch(error => console.warn('[AMB] The bar that saves a workflow back did not load.', error));
    };
    api.addEventListener('graphChanged', look);
    stop = app.extensionManager?.workflow?.$onAction?.(({ name, after }) => {
        if (name === 'openWorkflow') after(look);
    });
    look();
}
