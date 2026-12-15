/* Pose editor controls, local history and explicit library/graph actions. */
import { beginPoseWiring } from './mcp_canvas_edit.js';
import { bindPoseDrag, followPose, placeImage } from './pose_drop.js';
import { portablePose, exportPose } from './pose_exchange.js';
import { iconButton } from './ui_ai_icons.js';
import { poseStage } from './ui_pose_stage.js';
import { toggleHidden } from './pose_geometry.js';
import { resolveLocale, translate as t } from './locales.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { poseSaveForm } from './ui_pose_save.js';
import {
    POSE_SIZES, canvasTarget, watchPoseCanvas, familyLabel, placePoseBlock, poseBlock, poseDetail, savePose, renderPose, sizeForAspect,
} from './pose_library.js';

const words = value => value?.[resolveLocale()] || value?.en || value?.zh || '';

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
    if (['poseWrongTarget','poseStale'].some(key => t(key) === error.message)) return error.message;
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

export function poseAdjust(holder, { owner, target, finish, onSaved, onDraft, showLack, scope }) {
    let pose, original, request = 0, busy = false, hiding = false;
    let history = [], future = [];
    // Drafts and their histories live only for the lifetime of this picker.
    const drafts = new Map();
    const canvasSize = target.width && target.height ? [target.width, target.height] : null;
    const formSlot = el('div', 'anomalous-pose-form-slot');
    const panel = el('div', 'anomalous-pose-side-body');
    const stage = el('div', 'anomalous-pose-stage');
    const title = el('h3', 'anomalous-pose-side-title');
    const note = el('p', 'anomalous-pose-note');
    note.setAttribute('role', 'status');
    const editor = poseStage(stage, change);
    const toggles = el('div', 'anomalous-pose-toggles');
    const tool = (label, action) => button('anomalous-pose-toggle', t(label), action);
    const mirror = tool('poseMirror', () => change(p => { p.view.flip = !p.view.flip; }));
    const hide = tool('poseHide', () => { hiding = !hiding; draw(); });
    function step(from, to) {
        if (!from.length || busy) return;
        to.push(pose);
        pose = from.pop();
        say('');
        draw();
    }
    const historyButton = (key, keys, action) => iconButton('anomalous-pose-toggle anomalous-pose-history',
        'undo', t(key), action, { iconOnly:true, title:t(key) + ' (' + keys + ')' });
    const undo = historyButton('poseUndo', 'Ctrl+Z', () => step(history, future));
    const redo = historyButton('poseRedo', 'Ctrl+Shift+Z', () => step(future, history));
    redo.classList.add('is-redo');
    const reset = button('anomalous-pose-reset', t('poseReset'), () => change(p => Object.assign(p, structuredClone(original))));
    const groups = el('div', 'anomalous-pose-toggles');
    for (const [key, indices] of [['poseLegs',[8,9,10,11,12,13]], ['poseWrists',[4,7]], ['poseFeet',[10,13]]]) {
        groups.append(tool(key, () => change(p => toggleHidden(p, editor.person(), indices))));
    }
    groups.append(tool('poseRestore', () => change(p => { p.hidden[editor.person()] = []; })));
    const person = el('select', 'anomalous-pose-size-select');
    person.setAttribute('aria-label', t('poseChoosePerson'));
    person.onchange = () => { editor.select(Number(person.value)); draw(); };
    groups.prepend(person);
    toggles.append(title, mirror, hide, undo, redo, reset);

    const scale = slider(t('poseScale'), { min: .5, max: 1.5, step: .01 }, n => Math.round(n*100)+'%',
        n => editor.draw({ ...pose, view:{...pose.view, scale:n} }));
    scale.row.querySelector('input').onchange = e => change(p => { p.view.scale = Number(e.target.value); });
    const select = el('select', 'anomalous-pose-size-select');
    select.setAttribute('aria-label', t('poseSize'));
    select.onchange = () => change(p => { [p.view.width, p.view.height] = select.value.split('x').map(Number); });
    const settings = el('div', 'anomalous-pose-settings');
    settings.append(scale.row, select);

    const apply = button('anomalous-pose-secondary', t('poseApply'), () => run(applyToCanvas));
    apply.disabled = true;
    const reason = el('p', 'anomalous-pose-side-desc anomalous-pose-wire-reason');
    reason.setAttribute('role', 'status');
    let checked = '', generation = 0;
    function availability(message = '') {
        apply.disabled = Boolean(message);
        apply.title = message || t('poseApplyHint');
        reason.textContent = message;
        reason.hidden = !message;
    }
    async function refreshWiring() {
        if (scope.signal.aborted || !pose || busy) return;
        const here = canvasTarget();
        const key = JSON.stringify([here.problem, here.loader, here.model]);
        if (checked === key) return;
        checked = key;
        const current = ++generation;
        if (here.problem) return availability(t('poseCanvas_' + here.problem));
        availability(t('poseChecking'));
        try {
            const answer = await poseBlock({id:pose.id, loader:here.loader, main_base:here.model, check:true});
            if (current !== generation || scope.signal.aborted) return;
            if (answer.reason) return availability(problemText({...answer, message:answer.error}));
            const installed = Object.values(answer.nodes).every(spec => globalThis.LiteGraph?.registered_node_types?.[spec.class_type]);
            availability(installed ? '' : t('poseNeedsPack'));
        } catch (error) {
            if (current === generation && !scope.signal.aborted) availability(problemText(error));
        }
    }
    watchPoseCanvas(scope, refreshWiring);
    const keep = tool('poseSaveMine', saveMine);
    const save = tool('poseSave', () => run(overwrite));
    const more = el('details', 'anomalous-pose-options');
    const render = tool('poseRender', () => run(async () => {
        const picture = await renderPose(params());
        say(t('poseRendered', { file: picture.image }), 'ok');
    }));
    render.title = t('poseRenderHint');
    const download = tool('poseExport', () => exportPose(pose, words(pose.title)));
    more.append(el('summary', '', '•••'), download, render);
    more.querySelector('summary').title = t('poseMore');
    more.querySelector('summary').setAttribute('aria-label', t('poseMore'));
    const actions = el('div', 'anomalous-pose-more-actions');
    const insert = button('anomalous-pose-apply', t('poseInsert'), event => {
        if (busy || !pose) return;
        const wanted = params();
        followPose(event, stage, owner, scope, (position, destination) => place(wanted, null, position, destination));
    });
    insert.title = t('posePlaceGuide');
    bindPoseDrag(insert, owner, scope, () => pose && params(), place);
    actions.append(insert, apply);
    const saves = el('div', 'anomalous-pose-toggles');
    saves.append(save, keep, more);
    const hint = el('p', 'anomalous-pose-side-desc');
    const viewport = el('div', 'anomalous-pose-viewport');
    viewport.append(stage);
    panel.append(toggles, groups, viewport, hint, settings, actions, reason, saves);

    function say(text, tone = '') {
        if (tone === 'bad' && !holder.getClientRects().length) showWorkbenchToast(text);
        note.textContent = text;
        note.className = 'anomalous-pose-note' + (tone ? ' is-' + tone : '');
    }
    function change(edit) {
        if (!pose || busy) return;
        const next = structuredClone(pose);
        edit(next);
        if (JSON.stringify(next) !== JSON.stringify(pose)) {
            future.length = 0;
            history.push(pose);
            if (history.length > 60) history.shift();
            pose = next;
            say('');
        }
        draw();
    }
    function draw() {
        editor.hideMode(hiding);
        editor.draw(pose);
        mirror.setAttribute('aria-pressed', String(pose.view.flip));
        hide.hidden = !pose.editable;
        download.hidden = !pose.editable;
        hide.setAttribute('aria-pressed', String(hiding));
        groups.hidden = !hiding;
        hint.textContent = t(!pose.editable ? 'poseRaster' : hiding ? 'poseHideHint' : 'poseDragHint');
        person.hidden = !(pose.people?.length > 1);
        person.value = String(editor.person());
        redo.disabled = !future.length;
        const dirty = JSON.stringify(pose) !== JSON.stringify(original);
        reset.disabled = !dirty;
        if (history.length || future.length) {
            const preview = dirty ? stage.cloneNode(true) : null;
            if (preview) {
                preview.className = 'anomalous-pose-draft';
                preview.removeAttribute('tabindex');
                preview.setAttribute('aria-hidden','true');
                preview.querySelectorAll('circle[opacity="0.24"]').forEach(dot => dot.remove());
            }
            drafts.set(pose.id, {pose, original, history, future, preview});
        } else drafts.delete(pose.id);
        onDraft(pose.id);
        undo.disabled = !history.length;
        scale.set(pose.view.scale);
        select.value = [pose.view.width, pose.view.height].join('x');
        save.hidden = !pose.revision;
        keep.textContent = t(pose.revision ? 'poseSaveCopy' : 'poseSaveMine');
    }
    function mount(data, session) {
        pose = data;
        const [width, height] = canvasSize || sizeForAspect(pose.aspect);
        pose.view = {width, height, scale:1, flip:false, offset_x:0, offset_y:0, ...pose.view};
        original = session?.original || structuredClone(pose);
        hiding = false;
        history = session?.history || [];
        future = session?.future || [];
        person.replaceChildren(...(pose.people || []).map((_,i) => new Option(t('posePerson',{n:i+1}),String(i))));
        editor.reset();
        title.textContent = words(pose.title);
        title.title = [words(pose.title), words(pose.desc)].filter(Boolean).join('\n');
        more.open = false;
        select.replaceChildren();
        const choices = [canvasSize, [original.view.width, original.view.height], ...POSE_SIZES].filter(Boolean);
        for (const pair of choices) {
            const value = pair.join('x');
            if ([...select.options].some(o => o.value === value)) continue;
            const [w, h] = pair;
            select.add(new Option(pair === canvasSize ? t('poseSizeCanvas',{w,h}) : w+' × '+h, value));
        }
        holder.replaceChildren(formSlot, panel, note);
        draw();
        void refreshWiring();
    }
    async function show(next) {
        const id = ++request;
        pose = null;
        closeForm();
        say('');
        holder.replaceChildren(formSlot, el('p', 'anomalous-pose-side-empty', t(next ? 'poseLoading' : 'poseSideEmpty')), note);
        if (!next) return;
        const session = drafts.get(next.id);
        if (session) return mount(session.pose, session);
        try {
            const data = await poseDetail(next.id, scope.signal);
            if (request === id && !scope.signal.aborted) mount(data);
        } catch (error) {
            if (request !== id || scope.signal.aborted) return;
            holder.replaceChildren(formSlot, note);
            say(problemText(error), 'bad');
        }
    }
    async function run(action) {
        if (busy) return;
        busy = true;
        holder.closest('.anomalous-pose-picker').inert = true;
        say('');
        try { await action(); }
        catch (error) {
            if (scope.signal.aborted) return;
            say(error.status === 409 && !error.reason ? t('poseConflict') : problemText(error), 'bad');
            if (error.reason === 'missing_model') showLack(familyLabel(error.family));
        } finally {
            busy = false;
            void refreshWiring();
            const picker = holder.closest('.anomalous-pose-picker');
            if (picker) picker.inert = false;
        }
    }
    const params = (p = pose) => ({ id:p.id, ...p.view, ...(p.editable ? {draft:portablePose(p)} : {}) });

    function place(wanted, node = null, position = null, destination) {
        return run(async () => {
            const answer = await placeImage(wanted, node, position, scope.signal, destination);
            if (scope.signal.aborted) return;
            showWorkbenchToast(t(answer.unchanged ? 'poseUnchanged' : node ? 'poseReplaced' : 'poseInserted'));
            finish();
        });
    }
    function cardParams(card) {
        if (busy) return null;
        if (pose?.id === card.id) return params();
        const session = drafts.get(card.id);
        if (session) return params(session.pose);
        if (card.width && card.height) return {id:card.id, width:card.width, height:card.height};
        const [width, height] = canvasSize || sizeForAspect(card.aspect);
        return {id:card.id, width, height};
    }

    async function applyToCanvas() {
        const here = canvasTarget();
        if (here.problem) return availability(t('poseCanvas_' + here.problem));
        const {model, loader, ticket} = beginPoseWiring(null, scope.signal);
        checked = '';
        say(t('poseApplying'));
        const block = await poseBlock({ ...params(), main_base:model, loader });
        if (scope.signal.aborted) return;
        await placePoseBlock(block.nodes, block.roles, {ticket, model, family:block.family});
        showWorkbenchToast(t('posePlaced', {name:words(pose.title)}));
        finish();
    }

    async function overwrite() {
        if (!pose.revision || !pose.id.startsWith('user:')) return;
        const saved = await savePose({ ...portablePose(pose), name:pose.id.slice(5), revision:pose.revision });
        if (scope.signal.aborted) return;
        mount(saved);
        onSaved(saved, true);
        say(t('poseUpdated'), 'ok');
    }

    function showForm(form, heading) {
        formSlot.replaceChildren(el('div', 'anomalous-pose-form-head', heading), form);
        panel.inert = true;
        formSlot.setAttribute('data-anomalous-escape', '');
        holder.scrollTop = 0;
        const input = form.querySelector('input');
        input?.focus();
        input?.select();
    }
    function closeForm() {
        formSlot.replaceChildren();
        formSlot.removeAttribute('data-anomalous-escape');
        panel.inert = false;
    }
    function saveMine() {
        const wanted = structuredClone(params());
        showForm(poseSaveForm({
            title: (words(pose.title) + ' ' + t('poseMineSuffix')).slice(0, 60),
            source: async () => wanted.draft || {type:'input', image:(await renderPose(wanted)).image},
            onSaved: saved => {
                if (scope.signal.aborted) return;
                if (drafts.get(wanted.id)?.pose === pose && pose?.id === wanted.id) drafts.delete(wanted.id);
                closeForm();
                onSaved(saved);
            },
            onCancel: closeForm,
        }), t('poseSaveMineHead'));
    }

    scope.listen(window, 'keydown', event => {
        if (!pose || busy || !holder.contains(event.target) || event.isComposing) return;
        if (event.key === 'Escape' && panel.inert) {
            event.preventDefault();
            event.stopPropagation();
            formSlot.querySelector('button[type=button]')?.click();
            keep.focus();
            return;
        }
        const key = event.key?.toLowerCase();
        if (panel.inert || !['y','z'].includes(key) || !(event.ctrlKey || event.metaKey) ||
            event.altKey || event.target.matches?.('input[type=text],textarea')) return;
        event.preventDefault();
        event.stopPropagation();
        (key === 'y' || event.shiftKey ? redo : undo).click();
    }, true);
    function markCard(card) {
        const preview = drafts.get(card.dataset.id)?.preview;
        const frame = card.querySelector('.anomalous-pose-frame');
        frame.querySelector('.anomalous-pose-draft')?.remove();
        if (preview) frame.append(preview);
        card.classList.toggle('is-draft', Boolean(preview));
        const tag = card.querySelector('.anomalous-pose-card-tag');
        tag.dataset.kind ??= tag.textContent;
        tag.textContent = preview ? t('poseDraft') : tag.dataset.kind;
    }
    return { show, say, closeForm, cardParams, place, markCard, forget:id => drafts.delete(id) };
}
