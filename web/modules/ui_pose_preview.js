/**
 * One pose, looked at: a still skeleton (nothing here can bend it), its output size, "Place on canvas",
 * "Edit pose" and auto-wiring, and a ⋯ menu for export, picture only and delete.
 */
import { openActionMenu } from './action_menu.js';
import { exportPose, portablePose } from './pose_exchange.js';
import { resolveLocale, translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { poseStage } from './ui_pose_stage.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { renderPose } from './pose_library.js';

const words = value => value?.[resolveLocale()] || value?.en || value?.zh || '';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

function iconOnly(className, name, label, onClick) {
    const node = el('button', className);
    node.type = 'button';
    node.append(icon(name, 16));
    node.title = label;
    node.setAttribute('aria-label', label);
    node.onclick = onClick;
    return node;
}

/** `onEdit()`, `onClose()`, `onDelete(item)`; `sizeOf(id)` is a pose's own framing. */
export function posePreview(holder, { drafts, size, sizeOf, actions, onEdit, onClose, onDelete }) {
    let item = null, data = null;
    const root = el('section', 'anomalous-pose-preview');
    root.setAttribute('data-anomalous-escape', '');
    root.tabIndex = -1;
    const title = el('h3', 'anomalous-pose-preview-title');
    const meta = el('div', 'anomalous-pose-preview-meta');
    const names = el('div', 'anomalous-pose-preview-names');
    names.append(title, meta);
    const more = iconOnly('anomalous-pose-icon-button', 'dots', t('poseMore'), () => menu());
    more.setAttribute('aria-haspopup', 'menu');
    const close = iconOnly('anomalous-pose-icon-button', 'close', t('close'), () => onClose());
    const head = el('div', 'anomalous-pose-preview-head');
    head.append(names, more, close);
    const stage = el('div', 'anomalous-pose-stage');
    const figure = poseStage(stage, () => {}, { readOnly: true });
    const view = el('div', 'anomalous-pose-viewport');
    view.append(stage);
    const desc = el('p', 'anomalous-pose-preview-desc');
    const sizeRow = el('div', 'anomalous-pose-preview-size');
    const control = actions.controlChip();
    const setting = (word, chip) => {
        const pair = el('span', 'anomalous-pose-setting');
        pair.append(el('span', 'anomalous-pose-preview-label', t(word)), chip);
        return pair;
    };
    const edit = el('button', 'anomalous-pose-secondary anomalous-pose-edit');
    edit.type = 'button';
    edit.append(icon('pencil', 15), el('span'));
    edit.onclick = () => onEdit();
    const buttons = el('div', 'anomalous-pose-preview-actions');
    buttons.append(actions.insertButton(() => stage), edit);
    const wire = actions.wireControl();
    const wireRow = el('div', 'anomalous-pose-preview-wire');
    wireRow.append(wire.button, wire.reason);
    const note = el('p', 'anomalous-pose-note');
    note.setAttribute('role', 'status');
    root.append(head, view, desc, sizeRow, buttons, wireRow, note);

    /** What a placement uses: the draft of this window if there is one, framed at the chosen size. */
    function shown() {
        if (!data) return null;
        const pose = structuredClone(drafts.get(data.id)?.pose || data);
        const [width, height] = size.resolve(sizeOf(data.id));
        pose.view = { scale: 1, flip: false, offset_x: 0, offset_y: 0, ...pose.view, width, height };
        return pose;
    }
    function params() {
        const pose = shown();
        return pose && { id: pose.id, ...pose.view, ...(pose.editable ? { draft: portablePose(pose) } : {}) };
    }
    function say(text, tone = '') {
        if (tone === 'bad' && !root.isConnected) showWorkbenchToast(text);
        note.textContent = text;
        note.className = 'anomalous-pose-note' + (tone ? ' is-' + tone : '');
    }
    function draw() {
        const pose = shown();
        if (!pose) return;
        figure.draw(pose);
        const draft = drafts.has(pose.id);
        meta.replaceChildren(
            el('span', '', t('poseCategory_' + item.category)),
            el('span', '', pose.editable ? t('poseKind_json') : 'PNG'),
            ...(draft ? [el('span', 'anomalous-pose-badge is-draft', t('poseDraft'))] : []));
    }

    /** Show list entry `entry` with its detail `detail`. */
    function open(entry, detail) {
        const same = data?.id === detail.id && root.isConnected;
        item = entry;
        data = detail;
        title.textContent = words(detail.title);
        title.title = words(detail.title);
        desc.textContent = words(detail.desc);
        desc.hidden = !desc.textContent;
        edit.lastChild.textContent = t(detail.editable ? 'poseEdit' : 'poseAdjustPicture');
        sizeRow.replaceChildren(setting('poseOutput', size.chip(() => sizeOf(detail.id))), setting('poseControl', control));
        if (!same) say('');
        if (!root.isConnected) holder.replaceChildren(root);
        draw();
        void actions.refresh();
    }

    function menu() {
        const pose = shown();
        if (!pose) return;
        const entries = [];
        if (pose.editable) entries.push({ icon: '⤓', label: t('poseExport'), run: () => exportPose(pose, words(pose.title)) });
        entries.push({ icon: '▣', label: t('poseRender'), run: () => actions.run(async () => {
            const picture = await renderPose(params());
            say(t('poseRendered', { file: picture.image }), 'ok');
        }) });
        if (item.category === 'custom') entries.push({ icon: '🗑', label: t('poseDelete'), danger: true, run: () => onDelete(item) });
        more.setAttribute('aria-expanded', 'true');
        openActionMenu(more, entries, { onClose: () => more.setAttribute('aria-expanded', 'false') });
    }

    return {
        open, params, say, root,
        /** The output size or a draft changed. */
        refit() { if (root.isConnected) draw(); },
        get id() { return data?.id || null; },
        title: () => words(data?.title),
    };
}
