/**
 * Between the Workflows page and ComfyUI's own list (comfy_workflows.js): what is in it (`owner.comfyFlows`, shown as
 * cards by ui_comfy_cards.js), opening one of its files on the canvas, and, for the ⋯ of AMB's cards, a copy put into
 * it, but not from the sandbox, which could not take it back.
 */

import { translate as t } from './locales.js';
import { copyToComfy, listComfyWorkflows, openComfyWorkflow } from './comfy_workflows.js';
import { inSandbox } from './sandbox_mode.js';
import { anomalousAlert } from './ui_dialog.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const stamp = rows => (rows || []).map(row => `${row.path}:${row.modified}:${row.size}`).join();

/** Reads ComfyUI's list anew; `changed()` when it is another than the one shown. */
export async function refreshComfyFlows(owner, changed) {
    try {
        const { workflows } = await listComfyWorkflows();
        const other = stamp(workflows) !== stamp(owner.comfyFlows);
        owner.comfyFlows = workflows;
        if (other) changed();
    } catch (error) {
        console.warn('[AMB] ComfyUI\'s workflows could not be listed:', error); // AMB's own stay
    }
}

/** Opens ComfyUI's very file at `path` on the canvas, for its own save to go back to, and puts AMB's window away; whether it did. */
export async function openFromComfy(owner, path) {
    try {
        await openComfyWorkflow(path);
        owner?.close?.();
        return true;
    } catch (error) {
        console.error('[AMB] ComfyUI\'s workflow could not be opened:', error);
        await anomalousAlert(t('comfyFlowOpenError'));
        return false;
    }
}

/** Puts a copy of AMB's workflow in ComfyUI's list, and says under which name. */
export async function offerToComfy(owner, name, workflow) {
    if (inSandbox()) return showWorkbenchToast(t('comfyCopySandbox'), { label: t('dialogOk'), run: () => {} });
    try {
        const made = await copyToComfy(workflow, name);
        showWorkbenchToast(t(made.there ? 'comfyCopyThere' : 'comfyCopied', { name: made.name }));
        if (!made.there) await refreshComfyFlows(owner, () => !owner.recipeDetailView && owner.renderRecipeList(owner.recipeRecords || []));
    } catch (error) {
        console.error('[AMB] Could not put a copy in ComfyUI:', error);
        await anomalousAlert(t('comfyCopyError'));
    }
}
