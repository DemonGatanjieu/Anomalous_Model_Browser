/**
 * Handing something in Anomalous to an AI: "✦ Hand to AI" on a model's page, on an output image's inspector, on a
 * combo card, on a saved workflow's page, and 「交给 AI…」 in a node's and the canvas's right-click menu. Wherever it is
 * pressed, the thing lands in the one box a task starts from (handOver: the co-pilot's start, ui_copilot_home.js) with a
 * ready sentence to change, and goes along when that is sent: as what a new task is about (its id reaches the AI from
 * begin_task), or as a message to the AI already on a task. Sending makes the task here (createTask, startTask): it
 * opens in the co-pilot, which gives, until an AI takes it, the ways to hand it to an AI app and to connect one. For someone whose AI
 * took a task before, its sentence is copied and the AI app they opened last comes up with it (ui_ai_float.js handOff), and where
 * the browser has the desktop window the new task goes there (deskFirst): the user's next stop is the AI app. A run on this page that fails offers 「让 AI 看看」 for a moment (watchRunErrors).
 */

import { api } from '../../../scripts/api.js';
import { errorWords, followRuns, savedPictures } from './ai_canvas_sense.js';
import { fillDraft, startDraft } from './ai_start_draft.js';
import { translate as t } from './locales.js';
import { pictureItem } from './ui_ai_gallery_pick.js';
import { anomalousAlert, rehearsalSurfaceScope } from './ui_dialog.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const MAX_PICTURES = 4;
const ERROR_GAP_MS = 10000; // one offer for a run of failures

/** `{ok}` or what the server said, thrown. */
async function posted(path, body) {
    const response = await fetch(`/anomalous/ai_tasks${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
    return data;
}

/**
 * Makes `task` and returns it (null once `signal` aborted); throws what the server said when it could not.
 * `task`: {title, about: what it is about, switches: set on it first ({canvas: 'new' | 'current', privacy: true}),
 * beforeNote(taskId): runs before the words go, note: the user's first message, refs: the pictures and things that go
 * with it, notes: texts, a message each}. The canvas card's start (ui_ai_float_start.js) keeps the new task where it
 * is; startTask opens it.
 */
export async function createTask({ title, about = [], switches = {}, beforeNote = null, note = '', refs = [], notes = [] }, signal = null) {
    const data = await posted('', { title: String(title).trim(), about });
    const at = `/${encodeURIComponent(data.task?.id)}`;
    const first = note || refs.length ? [{ text: note, ...(refs.length ? { refs } : {}) }] : [];
    const steps = [...Object.entries(switches).map(([key, value]) => () => posted(at, { [key]: value })),
        ...(beforeNote ? [() => beforeNote(data.task.id)] : []),
        ...[...first, ...notes.map(text => ({ text }))].map(message => () => posted(`${at}/message`, message))];
    for (const step of steps) {
        if (signal?.aborted) return null;
        await step();
    }
    return signal?.aborted ? null : { ...data.task, recent_client: data.recent_client };
}

/**
 * Starts `task` (createTask) and, from the same press, hands its sentence to the AI app (handOff) and puts its card in
 * the desktop window (deskFirst); while AMB's window is open, where no AI ever took a task, or with no such window, opens
 * it in the co-pilot.
 * `leave()` first closes what would stand over it. A failure is said in a dialog. Resolves the task once it shows,
 * else undefined.
 */
export async function startTask(owner, task, leave = null) {
    const rehearsal = rehearsalSurfaceScope()?.signal;
    let made = null;
    try {
        made = await createTask(task, rehearsal);
    } catch (error) {
        if (!rehearsal?.aborted) await anomalousAlert(error.message);
        return;
    }
    if (!made || rehearsal?.aborted) return;
    leave?.();
    // The card and the workbench are loaded on demand: importing at top level closes a cycle (tests/load_order.mjs).
    if (!rehearsal && made.recent_client) {
        const { deskFirst, handOff } = await import('./ui_ai_float.js');
        await handOff(made);
        if (await deskFirst(made) && !owner?.modal?.classList.contains('visible')) return made;
    }
    const { openAiTask } = await import('./ui_ai_workbench.js');
    if (rehearsal?.aborted) return;
    openAiTask(owner, made.id);
    showWorkbenchToast(t('aiHandReadyGo'));
    return made;
}

/**
 * Puts something in the box a task starts from and opens it: `wish`, a ready sentence (the user's own words stay
 * over it); `start`, the way to start it goes with (ai_start_scenes.js); `things`, each a chip in the box: {name, about
 * (as a task names it), ref (as a message does), say (words added to the sentence)}; `pictures`, as the box keeps them;
 * `card`, the text that goes along whole for a card of the Characters page, {name, text}, with its own pictures only; `ask`, a question about the canvas in front, put in when the box
 * shows. `leave()` closes what it was handed from.
 */
async function handOver({ wish = '', start = '', things = [], pictures = [], card = null, ask = '' }, leave = null) {
    leave?.();
    if (things.length || pictures.length) {
        const others = card ? [] : startDraft.pictures.filter(kept => !pictures.some(item => item.id === kept.id));
        startDraft.pictures.splice(0, Infinity, ...[...pictures, ...others].slice(0, MAX_PICTURES));
        startDraft.things.splice(0, Infinity, ...things);
        startDraft.notes.splice(0, Infinity, ...(card ? [{ ...card, kind: 'text', card: true }] : []), ...startDraft.notes.filter(note => !note.card)); // the user's own stay
        Object.assign(startDraft, { start, handed: true });
    }
    if (wish) fillDraft(startDraft, wish);
    startDraft.ask = ask;
    await (await import('./ui_ai_workbench.js')).openAiTask(null, null); // it imports this: loaded when used
}

/** A model on its page; `where` is {type, path_idx, subfolder} as the browser lists it. */
export function handModelToAi(model, where) {
    const name = model.metadata?.custom_name || model.metadata?.name || model.filename;
    const folder = String(where.subfolder || '').replace(/^\/+|\/+$/g, '');
    const id = `${where.type}:${where.path_idx}:${folder ? `${folder}/` : ''}${model.filename}`;
    return handOver({ start: 'say', wish: t('aiHandModelWish', { name }), things: [{ name, about: { type: 'model', model_id: id, label: name }, ref: { kind: 'models', id, label: name } }] });
}

/** Output pictures `images` ("subfolder/name.png"): to draw more after the first, the others along with it. */
export function handPicturesToAi(images, leave = null) {
    const pictures = images.map((id) => {
        const at = id.lastIndexOf('/');
        return pictureItem({ type: 'image', folder: 'output', filename: id.slice(at + 1), subfolder: id.slice(0, Math.max(0, at)) }, true);
    });
    return handOver({ start: 'picture', wish: t('aiHandImageWish', { name: pictures[0].title }), pictures }, leave);
}

/** An output image in the inspector (item: {filename, subfolder, sourceImage}); `leave` closes the inspector. */
export function handImageToAi(item, leave) {
    const source = item.sourceImage || { type: 'output', filename: item.filename, subfolder: item.subfolder || '' };
    if (source.type && source.type !== 'output') return anomalousAlert(t('aiHandOutputOnly'));
    return handPicturesToAi([[source.subfolder, source.filename].filter(Boolean).join('/')], leave);
}

/** A saved workflow (its page on the Workflows page); `name` may go on with " / " and a preset's. */
export function handWorkflowToAi(name) {
    return handOver({ start: 'say', wish: t('aiHandWorkflowWish', { name }),
        things: [{ name, about: { type: 'workflow', name, label: name }, ref: { kind: 'workflows', id: name.split(' / ')[0], label: name } }] });
}

/** A combo (its card on the Combos page). */
export function handComboToAi({ name }) {
    return handOver({ start: 'say', wish: t('aiHandComboWish', { name }), things: [{ name, about: { type: 'combo', name, label: name }, ref: { kind: 'combos', id: name, label: name } }] });
}

/** A card of the Characters page: `text` goes along whole, the card in words or what to look for in `pictures`; `wish`: the sentence to begin with. */
export function handCastToAi({ name, wish, text, pictures = [] }) {
    return handOver({ start: 'say', wish, pictures, card: { name: t('castAiNote', { name }), text },
        things: [{ name, about: { type: 'combo', name, label: name }, ref: { kind: 'combos', id: name, label: name } }] });
}

/** The canvas (the box beside it already asks about it), or `node` on it: the pictures it shows, else the node. */
export function handCanvasToAi(node = null) {
    if (!node) return handOver({});
    const pictures = savedPictures(node).map(item => [item.subfolder, item.filename].filter(Boolean).join('/'));
    if (pictures.length) return handPicturesToAi(pictures);
    const name = `#${node.id} ${node.title || node.type}`;
    return handOver({ wish: t('aiNodeWish_explain'), things: [{ name, say: t('aiCanvasOfNode', { node: name }) }] });
}

/** Offers 「让 AI 看看」 when a run fails on this page, with ComfyUI's words; the starts offer it too (ai_canvas_sense.js). */
export function watchRunErrors() {
    followRuns();
    let last = 0;
    api.addEventListener('execution_error', ({ detail }) => {
        if (Date.now() - last < ERROR_GAP_MS) return;
        last = Date.now();
        const why = errorWords(detail?.node_type, detail?.exception_message);
        showWorkbenchToast(t('aiRunFailed', { why: why.slice(0, 120) }), { label: t('aiRunFailedAsk'), run: () => void handOver({ ask: 'error' }) });
    });
}
