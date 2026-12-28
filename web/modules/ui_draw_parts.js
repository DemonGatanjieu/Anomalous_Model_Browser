/**
 * What Home's box (ui_home_draw.js) and an opened card (ui_cast_draw.js) share of drawing on this computer (draw_here.js):
 * the button that says what draws and its menu to change it, and the line that says how the run goes or why it came to nothing.
 */

import { drawAsWritten, drawing } from './draw_here.js';
import { translate as t } from './locales.js';
import { kindWords } from './locales_control.js';
import { familyLabel, listPoses } from './pose_library.js';
import { icon } from './ui_ai_icons.js';
import { modelThumb, openModelPicker } from './ui_ai_model_pick.js';
import { button, el } from './ui_dom.js';
import { createViewScope } from './ui_lifecycle.js';
import { poseModels } from './ui_pose_models.js';
import { openWorkflowPicker } from './ui_workflow_pick.js';

/** The menu of what can draw, from button `from`: a model, a workflow of the user's, the canvas; `pick(way)` hears the choice. */
export function wayMenu(ways, now, from, pick) {
    return [
        ways.models.length && { svg: icon('box', 16).outerHTML, label: t('drawPickModel'), run: () => openModelPicker({
            title: t('drawPickModelTitle'), max: 1, min: 1, pickCloses: true, from, picked: now?.kind === 'model' ? [now.value] : [],
            models: ways.models.map(item => ({ ...item.model, model_id: item.value, name: item.name, filename: item.value.split(/[\\/]/).pop(), base: item.base })),
            onDone: ([value]) => value && pick({ kind: 'model', value }),
        }) },
        ways.workflows.length && { svg: icon('workflows', 16).outerHTML, label: t('drawPickWorkflow'), run: () => openWorkflowPicker({
            title: t('drawPickWorkflowTitle'), workflows: ways.workflows, picked: now?.file || '', from,
            onDone: ({ file, name }) => pick({ kind: 'recipe', file, name }),
        }) },
        ways.canvas && { svg: icon('nodes', 16).outerHTML, label: t('drawPickCanvas'), run: () => pick({ kind: 'canvas' }) },
    ].filter(Boolean);
}

/** Puts `now`, what draws, on its button. */
export function paintWay(node, now) {
    const cover = now.model?.model?.preview_url ? modelThumb(now.model.model, 'anomalous-draw-cover') : icon({ model: 'box', recipe: 'workflows' }[now.kind] || 'nodes', 18);
    const name = now.kind === 'model' ? now.model.name : now.kind === 'recipe' ? t('drawWithRecipe', { name: now.name }) : t('drawWithCanvas');
    node.replaceChildren(cover, el('span', 'anomalous-draw-with', name), el('span', 'anomalous-draw-change', t('drawChange')));
    node.title = now.kind === 'model' ? now.value : name;
}

/** Why a run came to nothing, in the user's words where they are known. */
function plainWhy(why) {
    if (/not in list|Value not in/i.test(why)) return t('drawMissingModel');
    if (/Could not detect model type|HeaderTooLarge|InvalidHeader|MetadataIncompleteBuffer|deserializing header/i.test(why)) return t('drawBadModel');
    if (/out of memory|OutOfMemory|allocat/i.test(why)) return t('drawNoMemory');
    return why;
}

/** The button to where the control model is that a run of a pose or a depth map (`kind`) lacked for base family `family`. */
export const lackButton = (owner, kind, family) => button('anomalous-draw-small', t('poseModuleGet'), async () => {
    const models = poseModels(owner, createViewScope(), () => kind, kindWords(() => kind));
    models.update((await listPoses(undefined, kind)).control);
    models.show(familyLabel(family));
});

/** What there is to say of `run`, as elements; none when it went well. */
export function runLine(run) {
    if (run?.state === 'failed') {
        return [el('span', '', run.untranslated ? run.why : t('drawFailed', { why: plainWhy(run.why) })),
            ...(run.untranslated ? [button('anomalous-draw-small', t('drawAsWritten'), drawAsWritten)] : [])];
    }
    if (run?.state === 'stopped') return [el('span', '', t('drawState_stopped'))];
    if (run?.state === 'done') return run.pictures.length ? [] : [el('span', '', t('drawNoPicture'))];
    if (!run || !drawing()) return [];
    const known = run.state === 'drawing' && run.share != null;
    const line = el('span', 'anomalous-draw-track');
    if (known) line.style.setProperty('--share', String(run.share));
    line.classList.toggle('is-known', known);
    return [el('span', '', known ? t('drawState_share', { percent: Math.round(run.share * 100) }) : t(`drawState_${run.state}`)), line];
}
