/**
 * The focused pose editor: a large stage under one row of its scale, its tools (undo, mirror, hide joints, people, a
 * picture to pose after, pull freely, even out, reset)
 * and a view to zoom in on it (ui_pose_view.js), never the output;
 * and the ways to keep a change (save, save as). Opened from AMB's window it has the whole page (ui_pose_picker.js). The library's action bar under it sizes and places the pose. Drafts and their histories live in `drafts`, for the
 * lifetime of the library window; leaving keeps a draft, the cards show it.
 */
import { portablePose } from './pose_exchange.js';
import { ratio, toggleHidden } from './pose_geometry.js';
import { evenOut } from './pose_body.js';
import { resolveLocale, translate } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { keepFromCanvasUndo } from './canvas_history.js';
import { escapeTakenAbove } from './ui_pose_actions.js';
import { poseStage, stageCopy } from './ui_pose_stage.js';
import { peopleRow } from './ui_pose_people.js';
import { poseTrace } from './ui_pose_trace.js';
import { sharePhoto } from './control_photos.js';
import { coverOf } from './ui_control_tabs.js';
import { poseView } from './ui_pose_view.js';
import { poseSaveForm } from './ui_pose_save.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { kindOf, renderPose, savePose } from './pose_library.js';
import { el } from './ui_dom.js';

const words = value => value?.[resolveLocale()] || value?.en || value?.zh || '';

/** A toolbar button; `keys` (a shortcut) goes into its tooltip only. Icon-only ones are named by `label`. */
function tool(className, iconName, label, onClick, { iconOnly = false, keys = '' } = {}) {
    const node = el('button', className);
    node.type = 'button';
    if (iconName) node.append(icon(iconName, 16));
    // A tool with an icon is named by aria-label too, as the narrowest panel keeps only its icon.
    if (iconName || iconOnly) node.setAttribute('aria-label', label);
    if (!iconOnly) node.append(el('span', 'anomalous-pose-tool-word', label));
    node.title = keys ? `${label} (${keys})` : label;
    node.onclick = onClick;
    return node;
}

/** The view is a draft when its joints or framing differ from what was opened; the output size never counts. */
export const isDirty = session => JSON.stringify(session.pose) !== JSON.stringify(session.original);

/**
 * `size`: ui_pose_size's choice. `actions`: ui_pose_actions for this window. `sizeOf(id)`: the pose's own
 * framing. `onSaved(saved, updated)`, `onLeave()` back to the grid, `onDraft(id)` after a change. `t`: the words of the
 * tab's kind.
 */
export function poseEditor(holder, { scope, drafts, size, sizeOf, actions, onSaved, onLeave, onDraft, t = translate }) {
    let session = null, mode = '';  // the row open under the tools: '', 'hide', 'people' or 'trace'
    let free = false;               // joints pulled alone, bones as long as that takes
    const turn = name => { mode = mode === name ? '' : name; draw(); };
    const root = el('div', 'anomalous-pose-editor');
    root.setAttribute('data-anomalous-escape', '');
    const back = tool('anomalous-pose-quiet anomalous-pose-editor-back', 'arrowLeft', t('poseBack'), () => leave());
    const title = el('h3', 'anomalous-pose-editor-title');
    const badge = el('span', 'anomalous-pose-badge is-draft', t('poseDraft'));
    const heading = el('div', 'anomalous-pose-editor-heading');
    heading.append(title, badge);
    const step = (from, to) => {
        if (!session || !from.length || actions.busy) return;
        to.push(session.pose);
        session.pose = from.pop();
        say('');
        draw();
    };
    const undo = tool('anomalous-pose-tool', 'undo', t('poseUndo'), () => step(session.history, session.future), { iconOnly: true, keys: 'Ctrl+Z' });
    const redo = tool('anomalous-pose-tool is-redo', 'undo', t('poseRedo'), () => step(session.future, session.history), { iconOnly: true, keys: 'Ctrl+Shift+Z' });
    const mirror = tool('anomalous-pose-tool', 'swap', t('poseMirror'), () => change(p => { p.view.flip = !p.view.flip; }));
    const hide = tool('anomalous-pose-tool', 'eye', t('poseHide'), () => turn('hide'));
    const people = tool('anomalous-pose-tool', 'people', t('posePeople'), () => turn('people'));
    people.title = t('posePeopleTip');
    const trace = tool('anomalous-pose-tool', 'image', t('poseTrace'), () => turn('trace'));
    trace.title = t('poseTraceTip');
    const loose = tool('anomalous-pose-tool', 'stretch', t('poseFree'), () => { free = !free; draw(); });
    loose.title = t('poseFreeTip');
    const even = tool('anomalous-pose-tool', 'figure', t('poseEven'), () => setRight());
    even.title = t('poseEvenTip');
    const reset = tool('anomalous-pose-tool', 'reset', t('poseReset'), () => change(p => Object.assign(p, structuredClone(session.original))));
    reset.title = t('poseResetTip');
    const tools = el('div', 'anomalous-pose-editor-tools');
    tools.append(undo, redo, el('span', 'anomalous-pose-tool-gap'), mirror, hide, people, trace, el('span', 'anomalous-pose-tool-gap'), loose, even, reset);
    const saveAs = tool('anomalous-pose-quiet', '', t('poseSaveMine'), () => saveCopy());
    const save = tool('anomalous-pose-secondary', 'check', t('poseSave'), () => actions.run(overwrite));
    const saves = el('div', 'anomalous-pose-editor-saves');
    saves.append(saveAs, save);
    const top = el('div', 'anomalous-pose-editor-top');

    const person = el('select', 'anomalous-pose-select');
    person.setAttribute('aria-label', t('poseChoosePerson'));
    person.onchange = () => { editor.select(Number(person.value)); draw(); };
    const groups = el('div', 'anomalous-pose-editor-hide');
    groups.append(person);
    for (const [key, indices] of [['poseLegs', [8, 9, 10, 11, 12, 13]], ['poseWrists', [4, 7]], ['poseFeet', [10, 13]]])
        groups.append(tool('anomalous-pose-tool', '', t(key), () => change(p => toggleHidden(p, editor.person(), indices))));
    groups.append(tool('anomalous-pose-tool', '', t('poseRestore'), () => change(p => { p.hidden[editor.person()] = []; })),
        el('span', 'anomalous-pose-editor-hide-hint', t('poseHideHint')));

    const stage = el('div', 'anomalous-pose-stage');
    const under = poseTrace(stage, { t, tool, say, onChange: () => { if (session) draw(); } });
    const editor = poseStage(stage, change, { onDraw: under.place });
    const crowd = peopleRow({ t, tool, stage: editor, change, act: () => { draw(); stage.focus({ preventScroll: true }); } });
    const hint = el('p', 'anomalous-pose-editor-hint');
    const formSlot = el('div', 'anomalous-pose-form-slot');
    const viewport = el('div', 'anomalous-pose-viewport');
    viewport.append(stage, hint, formSlot);
    const view = poseView(viewport, stage, scope, { onChange: () => { if (session) drawHint(); } });
    const drawHint = () => { hint.textContent = t(view?.zoomed() ? 'poseViewHint' : !session.pose.editable ? 'poseRaster' : free ? 'poseFreeHint' : 'poseDragHint'); };

    const scale = el('label', 'anomalous-pose-slider');
    const scaleInput = el('input');
    Object.assign(scaleInput, { type: 'range', min: '.5', max: '1.5', step: '.01' });
    const scaleValue = el('output', 'anomalous-pose-slider-value');
    const scaleWord = el('span', '', t('poseScale'));
    scale.append(scaleWord, scaleInput, scaleValue, el('span', 'anomalous-pose-slider-note', t('poseScaleNote')));
    scaleInput.oninput = () => {
        scaleValue.textContent = Math.round(scaleInput.value * 100) + '%';
        editor.draw({ ...session.pose, view: { ...session.pose.view, scale: Number(scaleInput.value) } });
    };
    scaleInput.onchange = () => change(p => { p.view.scale = Number(scaleInput.value); });
    top.append(back, heading, scale, tools, saves);
    const note = el('p', 'anomalous-pose-note');
    note.setAttribute('role', 'status');
    root.append(top, groups, crowd.row, under.row, viewport, note);

    function say(text, tone = '') {
        if (tone === 'bad' && !root.isConnected) showWorkbenchToast(text);
        note.textContent = text;
        note.className = 'anomalous-pose-note' + (tone ? ' is-' + tone : '');
    }
    function change(edit) {
        if (!session || actions.busy) return;
        const next = structuredClone(session.pose);
        edit(next);
        if (JSON.stringify(next) !== JSON.stringify(session.pose)) {
            session.future.length = 0;
            session.history.push(session.pose);
            if (session.history.length > 60) session.history.shift();
            session.pose = next;
            say('');
        }
        draw();
    }
    /** Everybody's bones back in proportion; as opened is the measure while the people are the same ones. */
    function setRight() {
        const { people } = session.pose, opened = session.original.people;
        const right = people.map((p, i) => evenOut(p, ratio(session.pose), opened.length === people.length ? opened[i] : null));
        const count = right.reduce((sum, { changed }) => sum + changed, 0);
        change(p => { p.people = right.map(({ person }) => person); });
        showWorkbenchToast(count ? t('poseEvened', { count }) : t('poseEvenAlready'));  // a line under the stage would shrink it
    }
    /** The output size is a framing of every state, so undo never changes it and it never makes a draft. */
    function fit() {
        const [width, height] = size.resolve(sizeOf(session.original.id));
        for (const p of [session.pose, session.original, ...session.history, ...session.future]) Object.assign(p.view, { width, height });
    }
    function draw() {
        const { pose } = session;
        const count = pose.people?.length || 0;
        if (!count && mode) mode = '';
        if (count && editor.person() >= count) editor.select(count - 1);
        editor.hideMode(mode === 'hide');
        editor.peopleMode(mode === 'people');
        editor.freeMode(free);
        editor.draw(pose);
        mirror.setAttribute('aria-pressed', String(pose.view.flip));
        for (const [button, row, name] of [[hide, groups, 'hide'], [people, crowd.row, 'people'], [trace, under.row, 'trace']]) {
            button.hidden = !pose.editable;
            button.setAttribute('aria-pressed', String(mode === name));
            row.hidden = mode !== name;
        }
        loose.hidden = even.hidden = !pose.editable;
        loose.setAttribute('aria-pressed', String(free));
        crowd.draw(pose);
        under.drawRow();
        drawHint();
        view.drawn();
        hint.hidden = mode === 'hide' || mode === 'people';
        person.hidden = count < 2;
        if (person.length !== count) person.replaceChildren(...(pose.people || []).map((_, i) => new Option(t('posePerson', { n: i + 1 }), String(i))));
        person.value = String(editor.person());
        undo.disabled = !session.history.length;
        redo.disabled = !session.future.length;
        const dirty = isDirty(session);
        reset.disabled = !dirty;
        badge.hidden = !dirty;
        scaleInput.value = String(pose.view.scale);
        scaleValue.textContent = Math.round(pose.view.scale * 100) + '%';
        save.hidden = !pose.revision;
        saveAs.querySelector('span').textContent = t(pose.revision ? 'poseSaveCopy' : 'poseSaveMine');
        // A built-in pose has one way to keep a change; one of the user's own has two, "Save" first.
        saveAs.className = pose.revision ? 'anomalous-pose-quiet' : 'anomalous-pose-secondary';
        if (session.history.length || session.future.length) {
            // The library draws a changed skeleton itself; a picture moved about is shown as it lies on the stage.
            const preview = dirty && !pose.people ? stageCopy(stage, 'anomalous-pose-draft') : null;
            drafts.set(pose.id, { ...session, dirty, preview });
        } else drafts.delete(pose.id);
        onDraft(pose.id);
    }

    /** Open `data` (a pose detail), or its draft when this window has one. */
    function open(data) {
        const kept = drafts.get(data.id);
        const pose = kept?.pose || structuredClone(data);
        pose.view = { scale: 1, flip: false, offset_x: 0, offset_y: 0, ...pose.view };
        session = kept ? { pose, original: kept.original, history: kept.history, future: kept.future }
            : { pose, original: structuredClone(pose), history: [], future: [] };
        mode = '';
        free = false;
        fit();
        under.open(pose, coverOf(pose) !== 'show');
        editor.reset();
        scaleWord.textContent = t('poseScale');
        scale.title = t('poseScaleTip');
        title.textContent = words(pose.title);
        title.title = [words(pose.title), words(pose.desc)].filter(Boolean).join('\n');
        closeForm();
        say('');
        holder.replaceChildren(root);
        draw();
        view.reset();
        stage.focus({ preventScroll: true });
        void actions.refresh();
    }
    function leave() {
        if (actions.busy) return;
        closeForm();
        onLeave();
    }

    async function overwrite() {
        const { pose } = session;
        if (!pose.revision || !pose.id.startsWith('user:')) return;
        const saved = await savePose({ ...portablePose(pose), name: pose.id.slice(5), revision: pose.revision });
        if (scope.signal.aborted) return;
        drafts.delete(pose.id);
        await onSaved(saved, true);
    }
    function closeForm() {
        formSlot.replaceChildren();
        formSlot.removeAttribute('data-anomalous-escape');
        top.inert = stage.inert = false;
    }
    function saveCopy() {
        if (!session || actions.busy) return;
        const wanted = structuredClone(params());
        const { pose } = session;
        formSlot.replaceChildren(el('div', 'anomalous-pose-form-head', t('poseSaveMineHead')), poseSaveForm({
            title: (words(pose.title) + (pose.revision ? '' : t('poseMineSuffix'))).slice(0, 60),
            source: async () => ({ ...(wanted.draft || { type: 'input', image: (await renderPose(wanted)).image, kind: kindOf(wanted.id) }),
                ...(pose.veil ? { from: { id: pose.id } } : {}) }),
            onSaved: saved => {
                if (scope.signal.aborted) return;
                sharePhoto(wanted.id, saved.id);
                if (drafts.get(wanted.id)?.pose === session?.pose) drafts.delete(wanted.id);
                closeForm();
                onSaved(saved, false);
            },
            onCancel: () => { closeForm(); saveAs.focus(); },
        }));
        formSlot.setAttribute('data-anomalous-escape', '');
        top.inert = stage.inert = true;
        const input = formSlot.querySelector('input');
        input?.focus();
        input?.select();
    }
    function params(p = session?.pose) {
        if (!p) return null;
        return { id: p.id, ...p.view, ...(p.editable ? { draft: portablePose(p) } : {}) };
    }

    scope.listen(window, 'keydown', event => {
        if (!session || !root.isConnected || actions.busy || !root.contains(event.target) || event.isComposing) return;
        if (event.key === 'Escape') {
            if (escapeTakenAbove(root)) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            if (formSlot.childElementCount) { closeForm(); saveAs.focus(); }
            else if (mode) { const was = { hide, people, trace }[mode]; turn(mode); was.focus(); }
            else leave();
            return;
        }
        const key = event.key?.toLowerCase();
        if (formSlot.childElementCount || !['y', 'z'].includes(key) || !(event.ctrlKey || event.metaKey) ||
            event.altKey || event.target.matches?.('input[type=text],textarea')) return;
        event.preventDefault();
        event.stopPropagation();
        keepFromCanvasUndo(event);
        (key === 'y' || event.shiftKey ? redo : undo).click();
    }, true);

    return {
        open, params, say,
        /** The output size changed: reframe what is open. */
        refit() { if (session && root.isConnected) { fit(); draw(); } },
    };
}
