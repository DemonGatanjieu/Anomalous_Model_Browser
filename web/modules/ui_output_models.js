import { translate as t } from './locales.js';
import { text } from './ui_dom.js';
import { appendLocalPreview, fileBaseName } from './material_inspector.js';
import { findWorkflowHashRecord } from './recipe_provenance.js';
import { coverPages, uncoverPages } from './ui_video_rest.js';

async function request(action, body, signal) {
    const response = await fetch(`/anomalous/output_models/${action}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
    });
    if (!response.ok) {
        if (response.status === 503 && response.headers.get('content-type')?.includes('application/json')) {
            if ((await response.json()).code === 'engine_missing') throw new Error(t('historyBuildEngine'));
        }
        const errors = { 403: 'outputModelLocal', 404: 'outputModelGone', 429: 'outputModelBusy' };
        const message = errors[response.status] || 'outputModelFailed';
        throw new Error(`${t(message)} (HTTP ${response.status})`);
    }
    return response.json();
}

function snapshot(ref, workflow) {
    const name = ref.saved_value || ref.name;
    const record = findWorkflowHashRecord(workflow, ref.node_id, name);
    const hash = typeof record === 'string' ? record : record?.hash;
    const sha256 = typeof hash === 'string' && /^[\da-f]{64}$/i.test(hash.trim()) ? hash.trim() : '';
    const size = record?.size == null || record.size === '' ? null : Number(record.size);
    return { name, category: ref.category || 'other', sha256,
        size: sha256 && Number.isSafeInteger(size) && size >= 0 ? size : null };
}

function candidateRow(group, item, ref, match, open, signal, picks) {
    const slot = JSON.stringify([item.node_id, item.widget_index]);
    const row = text(group, 'div', '', 'anomalous-workbench-model-card');
    const info = text(row, 'div', '', 'anomalous-workbench-model-info');
    text(info, 'strong', fileBaseName(ref.name), 'anomalous-workbench-model-name').title = ref.name;
    if (item.loraWeights) text(info, 'span', t('outputModelLoraWeights', item.loraWeights), 'anomalous-workbench-lora-badge');
    const status = text(info, 'span', '', 'amb-lineage-status');
    status.setAttribute('role', 'status');
    // The card's state colours its status line: ok (verified), clue (name or size only), warn, bad, missing, choose, busy.
    const say = (state, message) => {
        row.dataset.state = state;
        status.textContent = message;
    };
    if (!match.total) { say('missing', t('outputModelMissing')); return; }

    const label = candidate => `${candidate.type} [${candidate.path_idx + 1}] / ${candidate.rel}`;
    const first = match.candidates[0];
    if (first.preview_url) {
        const preview = appendLocalPreview(row, first.preview_url, 'anomalous-workbench-model-thumb');
        row.prepend(preview);
    }
    if (first.notes) text(info, 'span', first.notes, 'anomalous-workbench-model-notes');
    let select;
    let choices = match.candidates;
    let fillChoices;
    let filterButton;
    if (match.total > 1) {
        select = document.createElement('select');
        select.className = 'amb-lineage-choices';
        select.setAttribute('aria-label', t('outputModelChoose'));
        fillChoices = result => {
            choices = result.candidates;
            select.replaceChildren(new Option(t('outputModelChooseCount', { shown: choices.length, total: result.total }), ''));
            choices.forEach((candidate, i) => select.add(new Option(label(candidate), String(i))));
        };
        fillChoices(match);
        info.append(select);
    } else {
        text(info, 'span', label(first), 'amb-lineage-path');
    }
    const action = text(row, 'button', '', 'anomalous-workbench-mini-action-btn');
    action.type = 'button';
    const selected = () => select ? (select.value === '' ? null : choices[Number(select.value)]) : first;
    const canVerify = c => ref.sha256 && /\.(?:safetensors|sft|gguf)$/i.test(c.rel) && (ref.size === null || ref.size === c.bytes);
    const describe = () => {
        const c = selected();
        action.hidden = !c;
        if (!c) { say('choose', t('outputModelAmbiguous')); return; }
        const named = fileBaseName(c.rel).toLowerCase() === fileBaseName(ref.name).toLowerCase();
        const wrongSize = ref.size !== null && ref.size !== c.bytes;
        say(wrongSize ? 'warn' : 'clue', t(wrongSize ? 'outputModelWrongSize' : named ? 'outputModelName' : 'outputModelSize'));
        action.textContent = t(canVerify(c) ? 'outputModelVerifyOpen' : 'workbenchLocateModel');
    };
    if (match.total > choices.length) {
        const form = document.createElement('form');
        form.className = 'amb-lineage-filter';
        const input = document.createElement('input');
        input.type = 'search';
        input.maxLength = 256;
        input.placeholder = t('outputModelFilter');
        input.setAttribute('aria-label', input.placeholder);
        form.append(input);
        const submit = text(form, 'button', t('outputModelFilterAction'), 'anomalous-workbench-mini-action-btn');
        filterButton = submit;
        submit.type = 'submit';
        info.insertBefore(form, select);
        form.onsubmit = async event => {
            event.preventDefault();
            if (submit.disabled) return;
            picks.delete(slot);
            submit.disabled = input.disabled = select.disabled = true;
            action.hidden = true;
            say('busy', t('outputModelLoading'));
            try {
                const filter = input.value.trim();
                const { name, size, category } = ref;
                const result = filter ? (await request('candidates', { refs: [{ name, size, category, filter }] }, signal)).matches[0] : match;
                if (signal.aborted) return;
                fillChoices(result);
                if (choices.length === 1) select.value = '0';
                describe();
                if (!result.total) say('missing', t('outputModelFilterEmpty'));
            } catch (error) {
                if (!signal.aborted) say('bad', error.message);
            } finally {
                submit.disabled = input.disabled = select.disabled = false;
            }
        };
    }
    if (select) select.onchange = () => { picks.delete(slot); describe(); };
    describe();
    action.onclick = async () => {
        const candidate = selected();
        const verify = canVerify(candidate);
        picks.delete(slot);
        action.disabled = true;
        if (filterButton) filterButton.disabled = true;
        if (select) select.disabled = true;
        say('busy', t(verify ? 'outputModelVerifying' : 'outputModelLoading'));
        try {
            const result = await request(verify ? 'verify' : 'open', {
                type: candidate.type, path_idx: candidate.path_idx, rel: candidate.rel, sha256: ref.sha256,
            }, signal);
            if (signal.aborted || !row.isConnected) return;
            if (verify && !result.verified) { say('bad', t('outputModelMismatch')); return; }
            if (verify) {
                say('ok', t('outputModelVerified'));
                if (item.node_id != null && Number.isInteger(item.widget_index) && result.receipt) {
                    picks.set(slot, { node_id: item.node_id, widget_index: item.widget_index, original: ref.name,
                        rel: candidate.rel, type: candidate.type, path_idx: candidate.path_idx, sha256: ref.sha256,
                        widget_value: result.widget_value, receipt: result.receipt });
                }
            }
            else describe();
            open(result.model, action);
        } catch (error) {
            if (!signal.aborted) say('bad', error.message);
        } finally {
            action.disabled = false;
            if (filterButton) filterButton.disabled = false;
            if (select) select.disabled = false;
        }
    };
}

export function outputModelList(groups, workflow, onOpen, signal, picks) {
    const root = document.createElement('div');
    root.className = 'anomalous-workbench-models-wrap';
    const headings = { base: 'materialModelBase', lora: 'materialModelLora', clip: 'materialModelClip',
        vae: 'materialModelVae', other: 'materialModelOther' };
    const refs = Object.values(groups).flat().map(item => snapshot(item, workflow));
    let started = false;
    async function load() {
        if (started) return;
        started = true;
        if (!refs.length) { text(root, 'div', t('workbenchNoModels'), 'anomalous-workbench-muted'); return; }
        root.textContent = t('outputModelLoading');
        try {
            const matches = [];
            for (let start = 0; start < refs.length; start += 32) {
                const batch = refs.slice(start, start + 32).map(({ name, category, size }) => ({ name, category, size }));
                const result = await request('candidates', { refs: batch }, signal);
                matches.push(...result.matches);
            }
            if (!root.isConnected || signal.aborted) return;
            root.replaceChildren();
            let i = 0;
            for (const [key, items] of Object.entries(groups)) {
                if (!items.length) continue;
                const group = text(root, 'section', '', 'anomalous-workbench-model-group');
                text(group, 'div', t(headings[key]), 'anomalous-workbench-model-group-title');
                for (const item of items) { candidateRow(group, item, refs[i], matches[i], onOpen, signal, picks); i++; }
            }
        } catch (error) {
            if (signal.aborted) return;
            root.textContent = error.message;
            const retry = text(root, 'button', t('refresh'), 'anomalous-workbench-mini-action-btn');
            retry.type = 'button';
            retry.onclick = () => { started = false; void load(); };
        }
    }
    return { root, load };
}

export function openOutputModel(current, model, restoreFocus, dismiss) {
    const owner = current.owner;
    const previous = { currentType: owner.currentType, currentPathIdx: owner.currentPathIdx,
        currentSubfolder: owner.currentSubfolder, currentDetailModel: owner.currentDetailModel,
        historyStack: owner.historyStack, recipeModelReturn: owner.recipeModelReturn };
    const panels = [owner.grid, owner.detailPanel, owner.galleryPanel, owner.doctorPanel,
        owner.assistantPanel, owner.paramPanel, owner.nbPanel].filter(Boolean);
    const displays = panels.map(panel => panel.style.display);
    const originalDetailVisible = owner.detailPanel.getClientRects().length > 0;
    owner.suspendModelHistory?.(true);
    current.overlay.classList.add('is-suspended');
    uncoverPages(current.overlay);
    owner.dismissInspectedImage = dismiss;
    current.returnFromModel = owner.recipeModelReturn = () => {
        current.returnFromModel = null;
        owner.dismissInspectedImage = null;
        Object.assign(owner, previous);
        owner.stopMediaInContainer?.(owner.detailPanel);
        owner.detailPanel.replaceChildren();
        if (originalDetailVisible && previous.currentDetailModel) owner.showDetail(previous.currentDetailModel);
        panels.forEach((panel, i) => { panel.style.display = displays[i]; });
        if (current.overlay.isConnected) {
            current.overlay.classList.remove('is-suspended');
            coverPages(current.overlay);
            owner.suspendModelHistory?.(false);
            if (restoreFocus?.isConnected) restoreFocus.focus({ preventScroll: true });
        }
    };

    owner.historyStack = [];
    owner.currentType = model.type || owner.currentType;
    owner.currentPathIdx = model.path_idx ?? model.path_index ?? 0;
    owner.currentSubfolder = model.subfolder || '/';
    owner.modal?.classList.add('visible');
    for (const panel of [owner.grid, owner.galleryPanel, owner.doctorPanel, owner.assistantPanel, owner.paramPanel, owner.nbPanel]) {
        if (panel) panel.style.display = 'none';
    }
    owner.showDetail(model);
    owner.detailPanel.querySelector('.anomalous-detail-back').focus();
}
