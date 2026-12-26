/**
 * The focused pose editor: a large stage under one row with the pose's name and whether it is saved (ui_pose_keep.js), its
 * scale and its tools (undo, mirror, hide joints, people, their build, a picture to pose after, pull freely, even out, reset); the
 * parts of the body beside the figure (ui_pose_parts.js) and a view to zoom in on it (ui_pose_view.js), never the output.
 * Opened from AMB's window it has the whole page (ui_pose_picker.js). The library's action bar under it sizes and places the
 * pose. Changes not yet saved and their histories live in `drafts`, the library's; leaving keeps one, the cards show it.
 */
import { portablePose } from './pose_exchange.js';
import { toggleHidden } from './pose_geometry.js';
import { translate } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { keepFromCanvasUndo } from './canvas_history.js';
import { escapeTakenAbove } from './ui_pose_actions.js';
import { poseStage, stageCopy } from './ui_pose_stage.js';
import { peopleRow } from './ui_pose_people.js';
import { buildRow } from './ui_pose_build.js';
import { evenPeople } from './pose_build.js';
import { poseTrace } from './ui_pose_trace.js';
import { coverOf } from './ui_control_tabs.js';
import { poseView } from './ui_pose_view.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { BLANK } from './pose_library.js';
import { isOwn, words } from './pose_keep.js';
import { keepRow } from './ui_pose_keep.js';
import { partsColumn } from './ui_pose_parts.js';
import { el } from './ui_dom.js';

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

/** There is something to save when the joints, the framing or the name differ from what was opened (the output size never
 * counts), or what was opened came off the canvas with no pose of the library behind it. */
const isDirty = session => session.fresh || session.name.trim() !== session.named || JSON.stringify(session.pose) !== JSON.stringify(session.original);
/** A pose with all of its framing said, always in the same order. */
const framed = pose => ({ ...pose, view: { scale: 1, flip: false, offset_x: 0, offset_y: 0, ...pose.view } });

/**
 * `size`: ui_pose_size's choice. `actions`: ui_pose_actions for this window. `sizeOf(id)`: the pose's own
 * framing. `onSave(kept, copy)` saves and gives the library's entry; `onSaved(saved, open)` once the editor goes on with it
 * (`open`: it has to be opened anew). `onLeave()` back to the grid, `onDraft(id)` after a change. `t`: the words of the tab's kind.
 */
export function poseEditor(holder, { scope, drafts, size, sizeOf, actions, onSave, onSaved, onLeave, onDraft, t = translate }) {
    let session = null, mode = '';  // the row open under the tools: '', 'hide', 'people', 'build' or 'trace'
    let free = false;               // joints pulled alone, bones as long as that takes
    const turn = name => { mode = mode === name ? '' : name; draw(); };
    const root = el('div', 'anomalous-pose-editor');
    root.setAttribute('data-anomalous-escape', '');
    const back = tool('anomalous-pose-quiet anomalous-pose-editor-back', 'arrowLeft', t('poseBack'), () => leave());
    const keep = keepRow({ t, onName: name => { session.name = name; draw(); }, onSave: copy => void store(copy), done: () => stage.focus({ preventScroll: true }) });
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
    const build = tool('anomalous-pose-tool', 'body', t('poseBuild'), () => turn('build'));
    build.title = t('poseBuildTip');
    const trace = tool('anomalous-pose-tool', 'image', t('poseTrace'), () => turn('trace'));
    trace.title = t('poseTraceTip');
    const loose = tool('anomalous-pose-tool', 'stretch', t('poseFree'), () => { free = !free; draw(); });
    loose.title = t('poseFreeTip');
    const even = tool('anomalous-pose-tool', 'figure', t('poseEven'), () => setRight());
    even.title = t('poseEvenTip');
    const reset = tool('anomalous-pose-tool', 'reset', t('poseReset'), () => {
        session.name = session.named;
        change(p => {
            for (const key of Object.keys(p)) delete p[key];
            Object.assign(p, structuredClone(session.original));
        });
    });
    reset.title = t('poseResetTip');
    const tools = el('div', 'anomalous-pose-editor-tools');
    tools.append(undo, redo, el('span', 'anomalous-pose-tool-gap'), mirror, hide, people, build, trace, el('span', 'anomalous-pose-tool-gap'), loose, even, reset);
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
    const act = () => { draw(); stage.focus({ preventScroll: true }); };
    const editor = poseStage(stage, change, { onDraw: under.place, fixed: under.fits, onChoose: () => { if (session) drawChosen(); } });
    const crowd = peopleRow({ t, tool, stage: editor, change, act });
    const figure = buildRow({ t, tool, stage: editor, change, act });
    const parts = partsColumn({ t, stage: editor, act });
    const hint = el('p', 'anomalous-pose-editor-hint');
    const viewport = el('div', 'anomalous-pose-viewport');
    viewport.append(stage, parts.root, hint);
    const view = poseView(viewport, stage, scope, { onChange: () => { if (session) drawHint(); } });
    const drawHint = () => { hint.textContent = t(editor.chosen().size > 1 ? 'poseGroupHint' : view?.zoomed() ? 'poseViewHint' : !session.pose.editable ? 'poseRaster' : free ? 'poseFreeHint' : 'poseDragHint'); };
    const drawChosen = () => { parts.draw(session.pose); drawHint(); };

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
    top.append(back, keep.heading, scale, tools, keep.saves);
    const note = el('p', 'anomalous-pose-note');
    note.setAttribute('role', 'status');
    root.append(top, groups, crowd.row, figure.row, under.row, viewport, note);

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
    function setRight() {
        const { people, changed: count } = evenPeople(session.pose, session.original);
        change(p => { p.people = people; });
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
        for (const [button, row, name] of [[hide, groups, 'hide'], [people, crowd.row, 'people'], [build, figure.row, 'build'], [trace, under.row, 'trace']]) {
            button.hidden = !pose.editable;
            button.setAttribute('aria-pressed', String(mode === name));
            row.hidden = mode !== name;
        }
        loose.hidden = even.hidden = !pose.editable;
        loose.setAttribute('aria-pressed', String(free));
        crowd.draw(pose);
        figure.draw(pose);
        parts.root.hidden = !pose.editable || mode === 'hide' || mode === 'people';
        under.drawRow();
        drawChosen();
        view.drawn();
        hint.hidden = mode === 'hide' || mode === 'people';
        person.hidden = count < 2;
        if (person.length !== count) person.replaceChildren(...(pose.people || []).map((_, i) => new Option(t('posePerson', { n: i + 1 }), String(i))));
        person.value = String(editor.person());
        undo.disabled = !session.history.length;
        redo.disabled = !session.future.length;
        const dirty = isDirty(session), changed = Boolean(session.history.length || session.future.length || session.fresh || dirty);
        reset.disabled = !dirty;
        keep.draw({ title: session.name, desc: words(pose.desc), own: isOwn(pose), picture: !pose.people, changed: dirty });
        scaleInput.value = String(pose.view.scale);
        scaleValue.textContent = Math.round(pose.view.scale * 100) + '%';
        if (changed) {
            // The library draws a changed skeleton itself; a picture moved about is shown as it lies on the stage.
            const preview = dirty && !pose.people ? stageCopy(stage, 'anomalous-pose-draft') : null;
            drafts.set(pose.id, { ...session, dirty, preview });
        } else drafts.delete(pose.id);
        onDraft(pose.id);
    }

    /** `placed`, a pose as it lies on the canvas (pose_render.py placed), goes on from the one it came from, so an undo goes back to that. */
    function fromCanvas(placed, kept) {
        const base = session.original, pose = structuredClone(framed({ ...base, ...placed, id: base.id }));
        for (const key of ['ratio', 'build']) if (placed.people && !placed[key]) delete pose[key];
        const { width, height } = session.pose.view;
        Object.assign(pose.view, { width, height });
        if (base.id === BLANK) Object.assign(session, { original: structuredClone(pose), fresh: true, name: t('posePlacedName'), named: t('posePlacedName') });
        if (JSON.stringify(pose) === JSON.stringify(session.pose)) return;
        if (kept || !session.fresh) session.history.push(session.pose);
        session.future.length = 0;
        session.pose = pose;
    }
    /** Open `data` (a pose detail), or the change kept of it; `placed`: as it lies on the canvas. */
    function open(data, placed = null) {
        const kept = drafts.get(data.id), pose = framed(kept?.pose || structuredClone(data)), named = words(data.title);
        session = kept ? { ...kept, pose } : { pose, original: structuredClone(pose), history: [], future: [], fresh: false, name: named, named };
        fit();
        if (placed) fromCanvas(placed, kept);
        mode = '';
        free = false;
        under.open(session.pose, coverOf(session.pose) !== 'show');
        editor.reset();
        scaleWord.textContent = t('poseScale');
        scale.title = t('poseScaleTip');
        say('');
        holder.replaceChildren(root);
        draw();
        view.reset();
        stage.focus({ preventScroll: true });
        void actions.refresh();
    }
    function leave() {
        if (!actions.busy) onLeave();
    }

    /** Save what is on the stage, or a `copy` of it. The editor goes on with the saved one, its undo steps too. */
    async function store(copy = false) {
        if (!session || (!copy && isOwn(session.pose) && !isDirty(session))) return;
        let picture = null;
        await actions.run(async () => {
            const { pose, name } = session, saved = await onSave({ pose, name }, copy);
            if (scope.signal.aborted) return;
            if (!pose.people) return void (picture = saved);
            const { id, category, title, desc, revision } = saved;
            for (const p of [session.pose, ...session.history, ...session.future]) Object.assign(p, { id, category, title, desc, revision });
            Object.assign(session, { original: structuredClone(session.pose), fresh: false, name: words(title), named: words(title) });
            under.renamed(id);
            draw();
            await onSaved(saved);
        });
        // A picture was drawn anew as it lay here: that one is opened, once the save is over.
        if (picture) await onSaved(picture, true);
        if (root.isConnected) stage.focus({ preventScroll: true });
    }
    function params(p = session?.pose) {
        if (!p) return null;
        return { id: p.id, ...p.view, ...(p.editable ? { draft: portablePose(p) } : {}) };
    }

    scope.listen(document, 'amb-pose-body', () => { if (session && root.isConnected) draw(); });
    scope.listen(window, 'keydown', event => {
        if (!session || !root.isConnected || event.isComposing) return;
        const key = event.key?.toLowerCase(), command = (event.ctrlKey || event.metaKey) && !event.altKey;
        // Anywhere on the page while a pose is being changed: ComfyUI would save its workflow.
        if (key === 's' && command && !event.shiftKey) {
            event.preventDefault();
            event.stopImmediatePropagation();
            // A picture's save is always one more: pressed again with nothing moved, it makes none.
            return void (session.pose.people || isDirty(session) ? store() : null);
        }
        if (actions.busy || !(root.contains(event.target) || event.target === document.body)) return;
        const typing = event.target.matches?.('input[type=text],textarea');
        if (event.key === 'Escape') {
            if (escapeTakenAbove(root)) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            if (typing) stage.focus({ preventScroll: true });
            else if (mode) { const was = { hide, people, build, trace }[mode]; turn(mode); was.focus(); }
            else if (editor.chosen().size > 1) editor.choose([]);
            else leave();
            return;
        }
        if (!['y', 'z'].includes(key) || !command || typing) return;
        event.preventDefault();
        event.stopPropagation();
        keepFromCanvasUndo(event);
        (key === 'y' || event.shiftKey ? redo : undo).click();
    }, true);

    return {
        open, params, say,
        /** The pose open comes from the library as `data` from now on: that is what a change of it is a change of. */
        opened(data) {
            if (!session || !root.isConnected || session.fresh || session.original.id !== data.id) return;
            session.original = framed(structuredClone(data));
            fit();
            draw();
        },
        /** The output size changed: reframe what is open. */
        refit() { if (session && root.isConnected) { fit(); draw(); } },
    };
}
