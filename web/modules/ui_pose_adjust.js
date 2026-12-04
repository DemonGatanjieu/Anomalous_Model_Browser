/**
 * The pose picker's side panel (ui_pose_picker.js): the chosen pose large, on black in the picture's own
 * shape, with light adjustments (mirror, size, up/down, picture size: the canvas's, else a common one), the
 * canvas it goes onto, and the actions: "Apply to canvas" (POST /anomalous/poses/block checks the canvas
 * model first; pose_library.js wires it to the sampler as one Ctrl+Z step), "Render to input", and "Save as
 * my pose" (ui_pose_save.js). Size and up/down show at once on the preview (a CSS transform matching the
 * server's drawing); mirror and picture size ask the preview again. What went wrong is said in plain words.
 */

import { resolveLocale, translate as t } from './locales.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { poseSaveForm } from './ui_pose_save.js';
import {
    POSE_SIZES, canvasTarget, familyLabel, placePoseBlock, poseBlock, previewSize, previewUrl, renderPose, sizeForAspect,
} from './pose_library.js';

const words = value => value?.[resolveLocale()] || value?.en || value?.zh || '';
const shortName = value => String(value || '').split(/[\\/]/).pop();

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

function button(className, label, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

/** A labelled slider with its value beside it; `say(value)` words the value. */
function slider(label, { min, max, step }, say, onInput) {
    const row = el('label', 'anomalous-pose-slider');
    const head = el('span', 'anomalous-pose-slider-head');
    const value = el('output', 'anomalous-pose-slider-value');
    head.append(el('span', '', label), value);
    const input = el('input');
    Object.assign(input, { type: 'range', min: String(min), max: String(max), step: String(step) });
    const set = (number) => {
        input.value = String(number);
        value.textContent = say(number);
    };
    input.oninput = () => {
        value.textContent = say(Number(input.value));
        onInput(Number(input.value));
    };
    row.append(head, input);
    return { row, set };
}

/** Plain words for a refused or failed pose: the server's reason code, else its status. */
function problemText(error) {
    const family = familyLabel(error.family);
    if (error.reason === 'unknown_base') return t('poseNoBase');
    if (error.reason === 'missing_model') return t('poseNoModel', { family });
    if (error.reason === 'blocked') {
        if (/not installed/i.test(error.message)) return t('poseNeedsPack');
        if (/SetUnionControlNetType/.test(error.message)) return t('poseUpdateComfy');
        if (/turned block/i.test(error.message)) return t('poseTurnedOff');
        return t('poseBlocked');
    }
    if (error.status === 403) return /sandbox/i.test(`${error.reason} ${error.message}`) ? t('poseSandbox') : t('poseLocalOnly');
    if (error.status === 404) return t('poseGone');
    return t('poseFailed', { error: error.message });
}

/**
 * Builds the panel into `holder`. `target`: the canvas as the window opened (pose_library.js canvasTarget);
 * `finish()` closes the picker and AMB's window once the pose is on the canvas; `onSaved(pose)` after a custom
 * pose was saved; `showLack(family)` opens the downloads of a family's pose model.
 */
export function poseAdjust(holder, { target, finish, onSaved, showLack }) {
    let pose = null;
    let flip = false;
    let scale = 1;
    let offset = 0;
    let sizeChoice = 'canvas';
    let busy = false;
    const canvasSize = target.width && target.height ? [target.width, target.height] : null;

    const empty = el('p', 'anomalous-pose-side-empty', t('poseSideEmpty'));
    const panel = el('div', 'anomalous-pose-side-body');
    const formSlot = el('div', 'anomalous-pose-form-slot');
    const stage = el('div', 'anomalous-pose-stage');
    const picture = el('img', 'anomalous-pose-stage-img');
    picture.alt = '';
    stage.append(picture);
    const title = el('h3', 'anomalous-pose-side-title');
    const desc = el('p', 'anomalous-pose-side-desc');

    const mirror = button('anomalous-pose-toggle', t('poseMirror'), () => {
        flip = !flip;
        draw();
    });
    const reset = button('anomalous-pose-reset', t('poseReset'), () => {
        flip = false;
        scale = 1;
        offset = 0;
        draw();
    });
    const toggles = el('div', 'anomalous-pose-toggles');
    toggles.append(mirror, reset);
    const size = slider(t('poseScale'), { min: 0.5, max: 1.5, step: 0.05 }, n => `${Math.round(n * 100)}%`, (n) => { scale = n; place(); });
    const move = slider(t('poseOffset'), { min: -0.3, max: 0.3, step: 0.02 }, (n) => {
        const percent = Math.round(Math.abs(n) * 100);
        return percent ? t(n < 0 ? 'poseOffsetUp' : 'poseOffsetDown', { percent }) : t('poseOffsetMiddle');
    }, (n) => { offset = n; place(); });

    const sizeRow = el('label', 'anomalous-pose-size');
    sizeRow.append(el('span', '', t('poseSize')));
    const select = el('select', 'anomalous-pose-size-select');
    const choices = [...(canvasSize ? [['canvas', t('poseSizeCanvas', { w: canvasSize[0], h: canvasSize[1] })]] : []),
        ...POSE_SIZES.map(([w, h]) => [`${w}x${h}`, t(w > h ? 'poseSizeLandscape' : w < h ? 'poseSizePortrait' : 'poseSizeSquare', { w, h })])];
    for (const [value, label] of choices) {
        const option = el('option', '', label);
        option.value = value;
        select.append(option);
    }
    select.onchange = () => {
        sizeChoice = select.value;
        draw();
    };
    sizeRow.append(select);

    const canvasLine = el('p', 'anomalous-pose-canvas');
    const note = el('p', 'anomalous-pose-note');
    note.setAttribute('role', 'status');
    const apply = button('anomalous-pose-apply', t('poseApply'), () => void applyToCanvas());
    apply.title = t('poseApplyHint');
    const render = button('anomalous-pose-secondary', t('poseRender'), () => void renderToInput());
    render.title = t('poseRenderHint');
    const keep = button('anomalous-pose-secondary', t('poseSaveMine'), () => saveMine());
    keep.title = t('poseSaveMineHint');
    const actions = el('div', 'anomalous-pose-actions');
    const more = el('div', 'anomalous-pose-more-actions');
    more.append(render, keep);
    actions.append(apply, more);
    panel.append(stage, title, desc, toggles, size.row, move.row, sizeRow, canvasLine, actions, note);
    holder.replaceChildren(formSlot, empty);

    function say(text, tone = '') {
        note.textContent = text || '';
        note.className = `anomalous-pose-note${tone ? ` is-${tone}` : ''}`;
    }

    const pictureSize = () => {
        if (sizeChoice === 'canvas' && canvasSize) return canvasSize;
        const picked = POSE_SIZES.find(([w, h]) => `${w}x${h}` === sizeChoice);
        return picked || sizeForAspect(pose?.aspect);
    };

    const params = () => {
        const [width, height] = pictureSize();
        return { id: pose.id, width, height, flip, scale, offset_y: offset };
    };

    /** Size and up/down on the preview: scaled about the centre, moved by a share of the picture's height. */
    function place() {
        picture.style.transform = `translateY(${(offset * 100).toFixed(1)}%) scale(${scale})`;
    }

    function draw() {
        if (!pose) return;
        const [width, height] = pictureSize();
        stage.style.setProperty('--amb-pose-ratio', String(width / height));
        const [w, h] = previewSize(width, height);
        const src = previewUrl(pose.id, w, h, flip);
        if (picture.getAttribute('src') !== src) picture.src = src;
        mirror.setAttribute('aria-pressed', String(flip));
        size.set(scale);
        move.set(offset);
        place();
    }

    function canvasWords() {
        const here = canvasTarget();
        if (here.problem) {
            canvasLine.textContent = t(`poseCanvas_${here.problem}`);
            canvasLine.classList.add('is-warn');
            return;
        }
        canvasLine.classList.remove('is-warn');
        canvasLine.textContent = t('poseCanvasLine', { model: shortName(here.model) || t('poseCanvasNoModel') });
    }

    function setBusy(on) {
        busy = on;
        for (const node of [apply, render, keep]) node.disabled = on;
    }

    async function applyToCanvas() {
        if (!pose || busy) return;
        const here = canvasTarget();
        if (here.problem) {
            say(t(`poseCanvas_${here.problem}`), 'bad');
            return;
        }
        setBusy(true);
        say(t('poseApplying'));
        try {
            const block = await poseBlock({ ...params(), main_base: here.model });
            await placePoseBlock(block.nodes, block.roles);
            showWorkbenchToast(t('posePlaced', { name: words(pose.title) }));
            finish();
        } catch (error) {
            say(problemText(error), 'bad');
            if (error.reason === 'missing_model') showLack(familyLabel(error.family));
        } finally {
            setBusy(false);
        }
    }

    async function renderToInput() {
        if (!pose || busy) return;
        setBusy(true);
        try {
            const picture = await renderPose(params());
            say(t('poseRendered', { file: picture.image }), 'ok');
        } catch (error) {
            say(problemText(error), 'bad');
        } finally {
            setBusy(false);
        }
    }

    function showForm(form, heading) {
        const head = el('div', 'anomalous-pose-form-head', heading);
        formSlot.replaceChildren(head, form);
        const input = form.querySelector('input');
        input?.focus();
        input?.select();
    }

    function closeForm() {
        formSlot.replaceChildren();
    }

    function saveMine() {
        if (!pose || busy) return;
        const wanted = params();
        showForm(poseSaveForm({
            title: `${words(pose.title)} ${t('poseMineSuffix')}`.slice(0, 60),
            source: async () => ({ type: 'input', image: (await renderPose(wanted)).image }),
            onSaved: (saved) => { closeForm(); onSaved(saved); },
            onCancel: closeForm,
        }), t('poseSaveMineHead'));
    }

    return {
        show(next) {
            pose = next;
            say('');
            if (!pose) {
                holder.replaceChildren(formSlot, empty);
                return;
            }
            flip = false;
            scale = 1;
            offset = 0;
            const fits = canvasSize ? 'canvas' : sizeForAspect(pose.aspect).join('x');
            sizeChoice = fits;
            select.value = fits;
            title.textContent = words(pose.title);
            desc.textContent = words(pose.desc);
            canvasWords();
            holder.replaceChildren(formSlot, panel);
            draw();
        },
        say,
        showForm,
        closeForm,
    };
}
