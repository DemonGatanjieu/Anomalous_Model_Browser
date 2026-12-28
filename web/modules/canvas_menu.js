/**
 * AMB's entries in the canvas's right-click menus (the extension's getNodeMenuItems and
 * getCanvasMenuItems hooks, browser_entry.js), as Settings -> Look & Interaction sets them
 * (canvas_menu_settings.js). A node's menu offers what Current node does for it — open it in
 * AMB, offer what comes next to it (tab_complete.js, as Tab does), say whether its prompt is positive or negative (prompt_boxes.js markPrompt), change its model by picture, insert a LoRA before / after, its saved values, the
 * model's pictures and details, the skeleton AMB put in it back to the editor, a pose or depth map read from its picture (or kept, when it is the node that read one:
 * ui_control_extract.js), save its values or the picked nodes as a combo — each only
 * where it applies; the empty canvas's menu opens the quick search and AMB's pages (one "Open AMB"
 * submenu, so the menu stays short wherever AMB's entries sit). Both keep a save of the
 * workflow (ui_snapshot_bar.js), open the job sheet (ui_job_sheet.js) and hand the canvas or the node to an AI
 * (ui_ai_handoff.js). `browser()` gives the browser,
 * made on first use.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales_control.js';
import { recordCanvasStep } from './canvas_history.js';
import { PROMPT_MARKS, markPrompt, promptBoxes } from './prompt_boxes.js';
import { collectPose } from './ui_pose_save.js';
import { loadedPicture, readerKind } from './control_outputs.js';
import { editPlaced, extractFromNode, keepNodeResult } from './ui_control_extract.js';
import { posePlacedIn } from './pose_use.js';
import { menuSettings } from './canvas_menu_settings.js';
import { loraInsertionCapabilities } from './graph_splice.js';
import { inferPickerModelType } from './model_picker.js';
import { modelComboWidgets } from './ui_node_model_picker.js';
import { hasComboNodes, menuNodes, saveSelectionAsCombo } from './ui_combo_structure.js';
import { saveNodeParameters } from './node_parameter_sets.js';
import { addMark } from './ui_snapshot_bar.js';
import { openJobSheet } from './ui_job_sheet.js';
import { handCanvasToAi } from './ui_ai_handoff.js';
import { anomalousPrompt } from './ui_dialog.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { openSettingsPage } from './ui_settings_page.js';
import { openQuickSearch } from './ui_quick_search.js';
import { startTabComplete } from './tab_complete.js';

const item = (content, run) => ({ content, callback: () => void run() });
const snapshotMark = () => [item(t('canvasMenuEntry_snapshotMark'), addMark)];
const jobSheet = () => [item(t('canvasMenuEntry_jobSheet'), openJobSheet)];

/** The widgets naming a model file that is set (not empty, not "None"). */
const setModels = node => modelComboWidgets(node).filter(widget => typeof widget.value === 'string' && widget.value && widget.value !== 'None');

/** The model AMB knows for `widget`'s file (with its type, path_idx and subfolder), or null. */
async function findModel(node, widget) {
    try {
        const pickerType = inferPickerModelType(node, widget);
        const response = await fetch(`/anomalous/find_model?search=${encodeURIComponent(widget.value.replace(/\\/g, '/'))}&folder_types=${pickerType.folderTypes.join(',')}`);
        const found = await response.json();
        if (found.status === 'success' && found.model) return found.model;
    } catch (error) {
        console.warn('[AMB] Could not look up the model:', error);
    }
    showWorkbenchToast(t('canvasMenuModelUnknown'));
    return null;
}

/** One label per model widget: the widget's name when the node has several. */
const perModel = (widgets, key) => widgets.map(widget => [widget, widgets.length > 1 ? `${t(key)}: ${widget.name}` : t(key)]);

/** What the user can say `node`'s text boxes are, other than now, for each box they write in. All on one level: a menu of ComfyUI's new node design opens no third. */
const promptRoles = node => promptBoxes(node, { fed: true, ignored: true }).filter(box => !box.fed || box.mark)
    .flatMap((box, index, all) => ['', ...PROMPT_MARKS].filter(mark => mark !== box.mark)
        .map(mark => item(t(`canvasMenuMark_${mark || 'auto'}`) + (all.length > 1 ? `: ${box.name}` : ''), () => {
            markPrompt(node, box.name, mark);
            recordCanvasStep(app); // the workflow is changed: it is saved with it
        })));

// Entry id -> (node, browser) => its menu items ([] where it does not apply).
const NODE_ITEMS = {
    open: (node, browser) => [item(t('canvasMenuOpen'), () => browser()?.showForNode(node))],
    nextNode: (node, browser) => [item(t('canvasMenuEntry_nextNode'), () => startTabComplete(node, browser))],
    promptRole: promptRoles,
    replaceModel: (node, browser) => perModel(modelComboWidgets(node), 'canvasMenuReplace')
        .map(([widget, label]) => item(label, () => browser()?._openGalleryReplacer(node, widget))),
    loraBefore: (node, browser) => loraInsertionCapabilities(node.graph, node).before.supported
        ? [item(t('canvasMenuLoraBefore'), () => browser()?.openLoraInsertionPicker(node, 'before'))] : [],
    loraAfter: (node, browser) => loraInsertionCapabilities(node.graph, node).after.supported
        ? [item(t('canvasMenuLoraAfter'), () => browser()?.openLoraInsertionPicker(node, 'after'))] : [],
    parameters: (node, browser) => node.widgets?.length
        ? [item(t('canvasMenuParameters'), () => browser()?.showForNode(node, { section: 'parameters' }))] : [],
    modelOutputs: (node, browser) => perModel(setModels(node), 'canvasMenuOutputs').map(([widget, label]) => item(label, async () => {
        const model = await findModel(node, widget);
        const owner = model && browser();
        if (!owner) return;
        owner.show();
        owner.showGeneratedGallery(model);
    })),
    modelDetails: (node, browser) => perModel(setModels(node), 'canvasMenuDetails').map(([widget, label]) => item(label, async () => {
        const model = await findModel(node, widget);
        if (model) browser()?.openModelDetail(model);
    })),
    editPose: (node, browser) => posePlacedIn(node)
        ? [item(t('canvasMenuEntry_editPose'), () => editPlaced(browser(), node))] : [],
    savePose: node => {
        const image = node.type === 'LoadImage' && node.widgets?.find(w => w.name === 'image')?.value;
        return typeof image === 'string' && /\.png( \[(input|output|temp)\])?$/i.test(image)
            ? [item(t('canvasMenuEntry_savePose'), () => collectPose(image))] : [];
    },
    extractPose: (node, browser) => loadedPicture(node) ? [item(t('canvasMenuEntry_extractPose'), () => extractFromNode(browser(), node, 'pose'))] : [],
    extractDepth: (node, browser) => loadedPicture(node) ? [item(t('canvasMenuEntry_extractDepth'), () => extractFromNode(browser(), node, 'depth'))] : [],
    keepControl: (node, browser) => readerKind(node) ? [item(t('canvasMenuEntry_keepControl'), () => keepNodeResult(browser(), node))] : [],
    saveParameters: node => node.widgets?.length ? [item(t('canvasMenuSaveParams'), async () => {
        const name = await anomalousPrompt(t('currentNodeSaveName'), node.title || node.type, t('currentNodeSave'));
        if (name === null) return;
        try {
            const result = await saveNodeParameters(node, name || node.title || node.type);
            showWorkbenchToast(t(result.status === 'duplicate' ? 'currentNodeSavedBefore' : 'currentNodeSaved', { name: result.name }));
        } catch (error) {
            console.error('[AMB] Could not save the node values:', error);
            showWorkbenchToast(t('currentNodeSaveFailed'));
        }
    })] : [],
    snapshotMark,
    jobSheet,
    handToAi: node => [item(t('canvasMenuEntry_handToAi'), () => handCanvasToAi(node))],
    saveCombo: (node, browser) => {
        const nodes = menuNodes(node);
        if (!hasComboNodes(nodes)) return [];
        const label = nodes.length > 1 ? t('comboMenuSaveMany', { count: nodes.length }) : t('comboMenuSave');
        return [item(label, () => {
            const owner = browser();
            if (owner) return saveSelectionAsCombo(owner, nodes);
        })];
    },
};

// Entry id -> (browser) => the empty canvas's items.
const CANVAS_ITEMS = {
    quickSearch: browser => [item(t('canvasMenuQuickSearch'), () => openQuickSearch(browser))],
    openPage: (browser) => {
        const pages = (browser()?.rail.visiblePages() || []).map(({ page, labelKey }) => item(t(labelKey), () => browser()?.show({ page })));
        return [{ content: t('canvasMenuOpenPage'), has_submenu: true, submenu: { options: pages } }];
    },
    snapshotMark,
    jobSheet,
    handToAi: () => [item(t('canvasMenuEntry_handToAi'), () => handCanvasToAi())],
};

/** The items of `list` that are on and apply, built by `builders`; a broken one is left out. */
function build(list, builders, ...args) {
    return list.filter(entry => entry.on).flatMap((entry) => {
        try {
            return builders[entry.id]?.(...args) || [];
        } catch (error) {
            console.warn(`[AMB] Canvas menu entry ${entry.id} failed:`, error);
            return [];
        }
    });
}

/** `items` as AMB's part of a menu: one submenu (ending in "Adjust this menu"), or right in it. */
function place(items, placement, browser) {
    if (!items.length) return [];
    if (placement === 'top') return [null, ...items];
    const adjust = item(t('canvasMenuAdjust'), () => {
        const owner = browser();
        if (!owner) return;
        owner.show();
        openSettingsPage(owner, { tab: 'look', section: 'canvas' });
    });
    return [null, { content: t('canvasMenuTitle'), has_submenu: true, submenu: { options: [...items, null, adjust] } }];
}

/** AMB's items for the menu of `node`. */
export function nodeMenuItems(node, browser) {
    const settings = menuSettings();
    return place(build(settings.node, NODE_ITEMS, node, browser), settings.placement, browser);
}

/** AMB's items for the empty canvas's menu. */
export function canvasMenuItems(browser) {
    const settings = menuSettings();
    return place(build(settings.canvas, CANVAS_ITEMS, browser), settings.placement, browser);
}
