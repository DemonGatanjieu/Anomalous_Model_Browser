/**
 * A gallery card's right-click menu: put the picture on the canvas as a Load Image node, open
 * its parameters, hand it to the AI (ui_ai_handoff.js), or read its pose or depth into the control library
 * (ui_control_extract.js). The picture is uploaded into the input folder the way a dropped file is
 * (ComfyUI keeps one copy of the same picture): a "name.png [output]" value would be flagged
 * as a missing file by ComfyUI's checks for any picture not made since ComfyUI started.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales_control.js';
import { recordCanvasStep } from './canvas_history.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { canvasPoint, followPointer } from './notebook_canvas.js';
import { openActionMenu } from './action_menu.js';
import { collectPose } from './ui_pose_save.js';
import { isPicture } from './control_outputs.js';
import { extractPicture } from './ui_control_extract.js';
import { handPicturesToAi } from './ui_ai_handoff.js';
import { veilSegment } from './ui_veil_menu.js';
import { outputId } from './media_veils.js';

const icon = paths => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
export const GALLERY_MENU_ICONS = {
    params: icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>'),
    canvas: icon('<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="9.8" r="1.5"/><path d="m4.5 17 4.4-4a1 1 0 0 1 1.3 0l2.8 2.4 2-1.8a1 1 0 0 1 1.3 0L19.5 17"/>'),
    ai: icon('<path d="M10.5 3.5c.8 4.6 2.6 6.4 7.2 7.2-4.6.8-6.4 2.6-7.2 7.2-.8-4.6-2.6-6.4-7.2-7.2 4.6-.8 6.4-2.6 7.2-7.2z"/><path d="M18.5 14.8c.3 1.7.9 2.3 2.6 2.6-1.7.3-2.3.9-2.6 2.6-.3-1.7-.9-2.3-2.6-2.6 1.7-.3 2.3-.9 2.6-2.6z"/>'),
    pose: icon('<circle cx="12" cy="5" r="2"/><path d="M12 7.5v6.5M6.5 11l5.5-1.5 4.5-4M12 14l-3.5 6.5M12 14l3.5 6.5"/>'),
    depth: icon('<path d="M12 3.2 21 8l-9 4.8L3 8z"/><path d="m3 12 9 4.8 9-4.8"/><path d="m3 16 9 4.8 9-4.8"/>'),
    tag: icon('<path d="M12 3.5H5.5a2 2 0 0 0-2 2V12l8.3 8.3a2 2 0 0 0 2.8 0l5.7-5.7a2 2 0 0 0 0-2.8Z"/><circle cx="8" cy="8" r="1.3"/>'),
};

/** The output picture uploaded into the input folder; its name there for a Load Image node. */
async function copyToInput(image) {
    const query = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder || '', type: 'output' });
    const picture = await fetch(`/view?${query}`);
    if (!picture.ok) throw new Error(`view ${picture.status}`);
    const blob = await picture.blob();
    const form = new FormData();
    form.append('image', new File([blob], image.filename, { type: blob.type }));
    form.append('type', 'input');
    const response = await fetch('/upload/image', { method: 'POST', body: form });
    if (!response.ok) throw new Error(`upload ${response.status}`);
    const data = await response.json();
    return data.subfolder ? `${data.subfolder}/${data.name}` : data.name;
}

/**
 * A Load Image node showing `image`: the browser closes and the node follows the pointer until a
 * click puts it down (Esc takes it off again), like a combo's Put on canvas. `at` is the click
 * that chose it, where the node starts.
 */
export async function insertLoadImageNode(owner, image, at) {
    const node = globalThis.LiteGraph?.createNode('LoadImage');
    const widget = node?.widgets?.find(item => item.name === 'image');
    let file = null;
    try {
        if (node && widget && app.graph) file = await copyToInput(image);
    } catch (error) {
        console.error('[AMB] Could not copy the picture into the input folder:', error);
    }
    if (!file) {
        showWorkbenchToast(t('galleryInsertNodeFailed'));
        return;
    }
    const [x, y] = canvasPoint(at);
    node.pos = [x - node.size[0] / 2, y - 20];
    app.graph.add(node);
    const choices = widget.options?.values;
    if (Array.isArray(choices) && !choices.includes(file)) choices.push(file);
    widget.value = file;
    widget.callback?.(file); // shows the picture in the node
    app.graph.setDirtyCanvas(true, true);
    owner.close();
    followPointer(owner, [{ node, relX: 0, relY: 0 }], () => recordCanvasStep(app));
    showWorkbenchToast(t('galleryInsertNodeFollow'));
}

/** Opens the menu at the pointer; `openDetails()` opens the picture's parameters. Organize & veil last. */
export function openGalleryCardMenu(event, image, { owner, openDetails, mark }) {
    event.preventDefault();
    const isOutput = !image.type || image.type === 'output';
    const source = { type: image.type || 'output', image: [image.subfolder, image.filename].filter(Boolean).join('/') };
    const read = (kind, svg, key) => ({ svg, label: t(key), run: () => extractPicture(owner, { kind, source }) });
    const primary = [
        { svg: GALLERY_MENU_ICONS.params, label: t('materialViewParameters'), run: openDetails },
        { svg: GALLERY_MENU_ICONS.canvas, label: t('galleryInsertAsNode'), run: (click) => insertLoadImageNode(owner, image, click) },
        ...(isOutput ? [{ svg: GALLERY_MENU_ICONS.ai, label: t('aiPicturesMenu'), run: () => handPicturesToAi(owner, [[image.subfolder, image.filename].filter(Boolean).join('/')]) }] : []),
        ...(/\.png$/i.test(image.filename) ? [{ svg: GALLERY_MENU_ICONS.pose, label: t('canvasMenuEntry_savePose'),
            run: () => collectPose(source.image, source.type) }] : []),
        ...(isPicture(image.filename) ? [read('pose', GALLERY_MENU_ICONS.pose, 'canvasMenuEntry_extractPose'),
            read('depth', GALLERY_MENU_ICONS.depth, 'canvasMenuEntry_extractDepth')] : []),
    ];
    const organize = [
        ...(mark ? [{ svg: GALLERY_MENU_ICONS.tag, label: t('markEdit'), run: mark }] : []),
        ...(isOutput ? veilSegment('items', outputId(image.subfolder, image.filename), image.filename) : []),
    ];
    openActionMenu(event, organize.length ? [...primary, { type: 'separator' }, ...organize] : primary);
}
