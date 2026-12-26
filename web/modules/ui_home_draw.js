/**
 * Home's box, 「想画什么？」: a sentence, 「直接画」 and the picture under it, with no AI app and no canvas to know
 * (draw_here.js does the drawing), or 「交给 AI」, which makes the same sentence a task beside the canvas. The box says
 * what it draws with and lets the user change it: another model, a workflow of theirs, or the canvas in front; a draft, a pose
 * or a depth map of the control library can go in, and the picture follows it. With no model yet it offers to bring one in. Under it, what
 * this visit drew: the newest large, a press opens it with its settings and workflow; draw again, let the AI go on, or keep
 * it as a workflow to draw with next time.
 */

import { openActionMenu } from './action_menu.js';
import { readStarters } from './ai_start_scenes.js';
import { outputUrl, picturePreview, pictureShown } from './ai_task_view.js';
import { draw, drawAgain, drawAsWritten, drawBox, drawing, drawnPictures, drawRun, drawWith, readWays, stopDrawing, watchDrawing, wayNow } from './draw_here.js';
import { kindWords, translate as t } from './locales_control.js';
import { familyLabel, kindOf, listPoses } from './pose_library.js';
import { handPicturesToAi, startTask } from './ui_ai_handoff.js';
import { icon } from './ui_ai_icons.js';
import { openPictures } from './ui_ai_images.js';
import { modelThumb, openModelPicker } from './ui_ai_model_pick.js';
import { openAiTask } from './ui_ai_workbench.js';
import { coverOf } from './ui_control_tabs.js';
import { anomalousAlert } from './ui_dialog.js';
import { button, el } from './ui_dom.js';
import { draftName, draftPicture, pickDraft } from './ui_draft_pick.js';
import { createViewScope } from './ui_lifecycle.js';
import { pickModelFiles } from './ui_model_import.js';
import { posePicture } from './ui_pose_drawing.js';
import { poseModels } from './ui_pose_models.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { keepPictureWorkflow } from './ui_recipe_drop.js';
import { openWorkflowPicker } from './ui_workflow_pick.js';

const NAME_CHARS = 30; // of the words, for a kept workflow

const withIcon = (node, name, label) => {
    node.append(icon(name, 16), el('span', '', label));
    return node;
};

/** Why a run came to nothing, in the user's words where they are known. */
function plainWhy(why) {
    if (/not in list|Value not in/i.test(why)) return t('drawMissingModel');
    if (/Could not detect model type|HeaderTooLarge|InvalidHeader|MetadataIncompleteBuffer|deserializing header/i.test(why)) return t('drawBadModel');
    if (/out of memory|OutOfMemory|allocat/i.test(why)) return t('drawNoMemory');
    return why;
}

export function homeDraw(owner) {
    const root = el('section', 'anomalous-draw');
    root.setAttribute('aria-label', t('homeTitle'));
    let ways = null; // what there is to draw with, once read

    const field = el('textarea', 'anomalous-draw-words');
    field.rows = 2;
    field.placeholder = t('drawPlaceholder');
    field.setAttribute('aria-label', t('homeTitle'));
    field.value = drawBox.words;
    field.oninput = () => { drawBox.words = field.value; };
    field.onkeydown = (event) => {
        if (event.key !== 'Escape') event.stopPropagation(); // the page's number keys
        if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
        event.preventDefault();
        if (!go.disabled && !drawing()) go.click();
    };

    const way = button('anomalous-draw-way', '', () => openActionMenu(way, choices()));
    const hand = withIcon(button('anomalous-draw-hand', '', () => toAi()), 'sparkle', t('aiHand'));
    hand.title = t('drawHandHint');
    const go = button('anomalous-draw-go', '', () => (drawing() ? stopDrawing() : start()));
    const bar = el('div', 'anomalous-draw-bar');
    const doing = el('div', 'anomalous-draw-doing');
    doing.append(hand, go);
    bar.append(way, doing);
    const slot = el('div', 'anomalous-draw-slot');
    const top = el('div', 'anomalous-draw-top');
    top.append(slot, field);
    const card = el('div', 'anomalous-draw-card');
    card.append(top, bar);
    const say = el('div', 'anomalous-draw-say');
    say.setAttribute('role', 'status');
    const made = el('div', 'anomalous-draw-made');
    root.append(card, say, made);

    async function start() {
        const words = drawBox.words.trim();
        if (!words) return field.focus();
        const now = ways && wayNow(ways);
        if (now) await draw({ words, draft: drawBox.draft, way: now });
    }

    function toAi() {
        const words = drawBox.words.trim(), { draft } = drawBox;
        if (!words && !draft) return openAiTask(owner, null);
        const kind = draft && kindOf(draft.id), say = kindWords(() => kind);
        const note = draft ? say('drawDraftForAi', { draft: say('draftForAi', { name: draftName(draft), id: draft.id }) }) + (draft.use?.draft ? t('drawPoseUnsaved') : '') : '';
        return startTask(owner, { title: words || say('drawDraftTask'), note, switches: { canvas: 'new' } });
    }

    /** Where to get the control model the pose or depth map lacks. */
    async function getControl(family) {
        const kind = kindOf(drawBox.draft?.id), models = poseModels(owner, createViewScope(), () => kind, kindWords(() => kind));
        const { control } = await listPoses(undefined, kind);
        models.update(control);
        models.show(family);
    }

    function choices() {
        const now = wayNow(ways);
        return [
            ways.models.length && { svg: icon('box', 16).outerHTML, label: t('drawPickModel'), run: () => openModelPicker({
                title: t('drawPickModelTitle'), max: 1, min: 1, pickCloses: true, from: way, picked: now?.kind === 'model' ? [now.value] : [],
                models: ways.models.map(item => ({ ...item.model, model_id: item.value, name: item.name, filename: item.value.split(/[\\/]/).pop(), base: item.base })),
                onDone: ([value]) => value && drawWith({ kind: 'model', value }),
            }) },
            ways.workflows.length && { svg: icon('workflows', 16).outerHTML, label: t('drawPickWorkflow'), run: () => openWorkflowPicker({
                title: t('drawPickWorkflowTitle'), workflows: ways.workflows, picked: now?.file || '', from: way,
                onDone: ({ file, name }) => drawWith({ kind: 'recipe', file, name }),
            }) },
            ways.canvas && { svg: icon('nodes', 16).outerHTML, label: t('drawPickCanvas'), run: () => drawWith({ kind: 'canvas' }) },
        ].filter(Boolean);
    }

    /** What to follow: a tile to put a draft in, or what is in, with an × to take it out. A pose is changed for another in the library. */
    function drawSlot() {
        const { draft } = drawBox;
        const kind = draft ? kindOf(draft.id) : 'draft', say = kindWords(() => kind);
        const library = () => { owner.controlWish = drawBox.draft || { id: 'pose' }; owner.goTo('poses'); };
        const open = button('anomalous-draw-draft', '', () => kind === 'draft' ? pickDraft(owner, { onPick: put, onPose: library, leave: () => owner.close() }) : library());
        open.title = say('draftPickHint');
        if (!draft) {
            open.append(icon('image', 18), el('span', '', t('draftPickAsk')));
            return slot.replaceChildren(open);
        }
        const img = draft.pose ? posePicture(draft.pose, { close: true }) : el('img');
        if (!draft.pose) Object.assign(img, { alt: '', src: draftPicture(draft) });
        open.append(img);
        open.classList.toggle('is-veiled', coverOf(draft) === 'blur');
        open.setAttribute('aria-label', `${say('draftPickAsk')}: ${draftName(draft)}`);
        const out = button('anomalous-draw-draft-out', '', () => put(null));
        out.append(icon('close', 12));
        out.title = say('draftPickDrop');
        out.setAttribute('aria-label', say('draftPickDrop'));
        slot.replaceChildren(open, out);
    }

    function put(draft) {
        drawBox.draft = draft;
        drawSlot();
        slot.querySelector('button').focus();
    }

    function drawWay() {
        const now = ways && wayNow(ways);
        way.hidden = !now;
        go.disabled = !now && !drawing();
        if (!now) return;
        const cover = now.model?.model?.preview_url ? modelThumb(now.model.model, 'anomalous-draw-cover') : icon({ model: 'box', recipe: 'workflows' }[now.kind] || 'nodes', 18);
        const name = now.kind === 'model' ? now.model.name : now.kind === 'recipe' ? t('drawWithRecipe', { name: now.name }) : t('drawWithCanvas');
        way.replaceChildren(cover, el('span', 'anomalous-draw-with', name), el('span', 'anomalous-draw-change', t('drawChange')));
        way.title = now.kind === 'model' ? now.value : name;
    }

    /** What the line under the box says: nothing to draw with, how the run goes, or why it stopped. */
    function drawSay() {
        const run = drawRun();
        const parts = [];
        if (ways && !wayNow(ways)) {
            parts.push(el('span', '', t(ways.any ? 'drawNoFit' : 'drawNoModels')));
            if (!ways.any) parts.push(button('anomalous-draw-small', t('homeImportModels'), () => pickModelFiles(owner)));
        } else if (run?.state === 'failed') {
            parts.push(el('span', '', run.untranslated ? run.why : t('drawFailed', { why: plainWhy(run.why) })));
            if (run.untranslated) parts.push(button('anomalous-draw-small', t('drawAsWritten'), drawAsWritten));
            if (run.lack && drawBox.draft?.use) parts.push(button('anomalous-draw-small', t('poseModuleGet'), () => getControl(familyLabel(run.lack))));
        } else if (drawing()) {
            const known = run.state === 'drawing' && run.share != null;
            const line = el('span', 'anomalous-draw-track');
            if (known) line.style.setProperty('--share', String(run.share));
            line.classList.toggle('is-known', known);
            parts.push(el('span', '', known ? t('drawState_share', { percent: Math.round(run.share * 100) }) : t(`drawState_${run.state}`)), line);
        } else if (run?.state === 'stopped') parts.push(el('span', '', t('drawState_stopped')));
        else if (run?.state === 'done' && !drawnPictures().length) parts.push(el('span', '', t('drawNoPicture')));
        say.setAttribute('aria-live', drawing() ? 'off' : 'polite'); // not every percent read out
        say.classList.toggle('is-bad', run?.state === 'failed');
        say.hidden = !parts.length;
        say.replaceChildren(...parts);
        go.replaceChildren(icon(drawing() ? 'stop' : 'pencil', 16), el('span', '', t(drawing() ? 'drawStop' : 'drawGo')));
        go.title = drawing() ? '' : t('drawGoHint');
        go.classList.toggle('is-stop', drawing());
    }

    let shown = null; // the picture shown large; a new run shows its own
    let newest = null;
    function drawMade() {
        const pictures = drawnPictures();
        made.hidden = !pictures.length;
        if (!pictures.length) return;
        if (pictures[0] !== newest) shown = newest = pictures[0];
        const big = button('anomalous-draw-picture', '', () => openPictures(owner, pictures, shown));
        big.title = t('drawSee');
        big.setAttribute('aria-label', t('drawSee'));
        const img = el('img');
        img.alt = '';
        img.src = pictureShown(shown);
        big.append(img);
        const side = el('div', 'anomalous-draw-next');
        const again = withIcon(button('anomalous-draw-small', '', drawAgain), 'undo', t('drawAgain'));
        again.disabled = drawing();
        const id = [shown.subfolder, shown.filename].filter(Boolean).join('/');
        const goOn = withIcon(button('anomalous-draw-small', '', () => handPicturesToAi([id], () => owner.close())), 'sparkle', t('drawToAi'));
        const keep = withIcon(button('anomalous-draw-small', '', () => keepIt(keep, shown)), 'star', t('drawKeep'));
        goOn.hidden = keep.hidden = shown.folder !== 'output';
        const sent = drawRun()?.sent;
        side.append(again, goOn, keep, ...(sent ? [el('p', 'anomalous-draw-sent', t('drawSent', { words: sent }))] : []));
        const others = el('div', 'anomalous-draw-others');
        if (pictures.length > 1) others.append(...pictures.map((picture) => {
            const node = button('anomalous-draw-other', '', () => { shown = picture; drawMade(); });
            node.setAttribute('aria-pressed', String(picture === shown));
            node.setAttribute('aria-label', picture.filename);
            const small = el('img');
            small.alt = '';
            small.loading = 'lazy';
            small.src = picturePreview(picture);
            node.append(small);
            return node;
        }));
        side.append(others);
        made.replaceChildren(big, side);
    }

    /** Keeps the picture's workflow, its words and model with it, as a card to draw with again. */
    async function keepIt(press, picture) {
        press.disabled = true;
        try {
            const kept = await keepPictureWorkflow(outputUrl(picture), picture.filename, drawBox.words.trim().slice(0, NAME_CHARS));
            if (kept.reason) throw new Error(t(`recipeDropReason_${kept.reason}`));
            showWorkbenchToast(t('drawKept', { name: kept.name }));
            await look();
        } catch (error) {
            press.disabled = false;
            await anomalousAlert(error.message);
        }
    }

    let told = '';
    /** After any change; how far a run is changes only its line, so what is pressed or looked at stays. */
    function redraw() {
        drawSay();
        const now = JSON.stringify([drawRun()?.state, drawBox.way]);
        if (now === told) return;
        told = now;
        drawWay();
        drawMade();
    }

    async function look() {
        ways = await readWays();
        told = '';
        redraw();
    }

    drawSlot();
    redraw();
    watchDrawing(root, redraw);
    void look();
    // An AI app that holds the short tool list cannot take what is handed over here: said before it is tried.
    void readStarters().then((data) => {
        if (!['core', 'mine'].includes(data?.app?.tools)) return;
        root.append(el('p', 'anomalous-draw-warn', t('aiStartShortList', { client: data.app.client })));
    });
    return root;
}
