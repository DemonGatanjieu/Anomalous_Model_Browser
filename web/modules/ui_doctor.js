/**
 * Model Check, the tool page: the models the open workflow uses and what is wrong with each
 * (model_check.js), with what can be done about it: put in the same file found under
 * another name or folder, take or leave a file of the same name or size, pick one by hand (the
 * node model picker), download it when its source is known (ui_model_download.js) or look it
 * up on Civitai; the person's remembered choices for this workflow, with Forget, and choices from
 * other workflows as suggestions (model_check_open.js). Node types this ComfyUI lacks are listed too: a
 * workflow with every model still does not run without them. Nothing in the workflow changes without a
 * press here. Uses the scan page's layout classes (18-scan-page.css).
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { missingNodeTypes } from './missing_nodes.js';
import { missingNodesList } from './ui_missing_nodes.js';
import { applyModelFix, checkWorkflowModels, fixWorkflowModels, isProblem, markReplaced, putInAll, replacedFrom } from './model_check.js';
import { currentOpening, forgetChoice, originalValue, rememberedFor, withMemory } from './model_check_open.js';
import { updateDoctorBanner } from './ui_doctor_banner.js';
import { fillDownloads } from './ui_model_download.js';
import { noteFix } from './model_check_sync.js';
import { syncBar } from './ui_model_sync.js';
import { anomalousAlert } from './ui_dialog.js';
import { el } from './ui_dom.js';

const MODEL_EXT = /\.(safetensors|ckpt|pt|bin|pth|sft|gguf)$/i;
const CANDIDATE_WHY = { size: 'doctorWhyCandidate', name: 'doctorWhySameName', 'name-size': 'doctorWhyLikely' };
// How sure a match is, next to the name: each one waits for a press, so each says how sure.
const LEVELS = {
    sure: ['●●●', 'doctorLevelSure'], likely: ['●●○', 'doctorLevelLikely'], maybe: ['●○○', 'doctorLevelMaybe'],
    chosen: ['✓', 'doctorLevelChosen'], ambiguous: ['○○○', 'doctorLevelUnclear'], conflict: ['○○○', 'doctorLevelConflict'], missing: ['○○○', 'doctorLevelNone'],
};
const ORDER = ['fixable', 'candidate', 'conflict', 'ambiguous', 'missing', 'changed'];
const MARKS = { fixable: '↻', candidate: '?', conflict: '✕', ambiguous: '?', missing: '✕', changed: '!', ready: '✓' };

function button(className, label, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    const current = currentOpening();
    node.onclick = event => current() && onClick(event);
    return node;
}

const fileName = (value) => String(value).split(/[\\/]/).pop();
// Found files first, then the person's earlier choices, then the rest by how much is known.
const rank = (entry) => (entry.remembered ? 0.5 : ORDER.indexOf(entry.state));
const nodeLabel = (entry) => `#${entry.node.id} ${entry.node.title || entry.node.type}`;

/** The page's first line: the models, then the nodes; that all is there is said only of what was looked at. */
function verdict(entries, here, fixable, missing, nodes) {
    const said = modelsVerdict(entries, here, fixable, missing);
    if (nodes.length) return `${said}${t('doctorNodesMissing', { count: nodes.length })}`;
    return missing || fixable ? said : `${said}${t('doctorNodesHere')}`;
}

/** How many models the workflow uses, then only the counts that are not zero. */
function modelsVerdict(entries, here, fixable, missing) {
    if (!entries.length) return t('doctorNoModels');
    if (!missing && !fixable) return t('doctorAllHere', { count: entries.length });
    const parts = [
        here && t('doctorStatHere', { count: here }),
        fixable && t('doctorStatFixable', { count: fixable }),
        missing && t('doctorStatMissing', { count: missing }),
    ].filter(Boolean);
    return t('doctorStatUsed', { count: entries.length, parts: parts.join(t('doctorStatJoin')) });
}

function reason(entry) {
    if (entry.remembered) return t('doctorWhyRemembered', { file: entry.remembered });
    switch (entry.state) {
        case 'fixable': return t(entry.via === 'spelling' ? 'doctorWhySpelling' : 'doctorWhyFound', { file: entry.target });
        case 'candidate': return t(CANDIDATE_WHY[entry.via], { file: entry.target });
        case 'conflict': return t('doctorWhyConflict');
        case 'ambiguous': return t('doctorWhyAmbiguous');
        case 'changed': return t('doctorWhyChanged');
        default: return t(entry.record ? 'doctorWhyNotHere' : 'doctorWhyNoRecord');
    }
}

function levelOf(entry) {
    if (entry.remembered) return 'chosen';
    if (entry.state === 'fixable') return 'sure';
    if (entry.state === 'candidate') return entry.via === 'name-size' ? 'likely' : 'maybe';
    return Object.hasOwn(LEVELS, entry.state) ? entry.state : '';
}

function title(entry) {
    const line = el('span', 'anomalous-doctor-title');
    line.append(el('span', 'anomalous-scan-row-name', fileName(entry.value)));
    const level = levelOf(entry);
    if (level) {
        const [dots, key] = LEVELS[level];
        line.append(el('span', `anomalous-doctor-level is-${level}`, `${dots} ${t(key)}`));
    }
    return line;
}

/** The hashes behind the verdict, folded. */
function proof(entry) {
    const line = (label, record) => {
        const parts = [record?.hash, record?.size && `${Number(record.size).toLocaleString()} B`].filter(Boolean);
        return el('div', '', `${label}: ${parts.join(' · ') || t('doctorProofNone')}`);
    };
    const details = el('details', 'anomalous-doctor-proof');
    details.append(el('summary', '', t('doctorProof')), line(t('doctorProofSaved'), entry.record), line(t('doctorProofLocal'), entry.local));
    return details;
}

/** The model's Civitai page by the workflow's hash, else a search by its file name. */
async function openOnCivitai(entry) {
    const tab = window.open('', '_blank'); // opened now: a window opened after the lookup is blocked
    let url = `https://civitai.com/search/models?sortBy=models_v9&query=${encodeURIComponent(fileName(entry.value).replace(MODEL_EXT, ''))}`;
    if (entry.record?.hash) {
        try {
            const res = await fetch(`https://civitai.com/api/v1/model-versions/by-hash/${encodeURIComponent(entry.record.hash)}`);
            const data = res.ok ? await res.json() : null;
            if (data?.modelId) {
                const domain = data.model?.nsfw || (data.nsfwLevel || 1) > 1 ? 'civitai.red' : 'civitai.com';
                url = `https://${domain}/models/${data.modelId}${data.id ? `?modelVersionId=${data.id}` : ''}`;
            }
        } catch (error) {
            console.warn('[AMB] Doctor: Civitai lookup by hash failed, searching by name.', error);
        }
    }
    if (tab) tab.location.href = url;
    else window.open(url, '_blank');
}

function pickByHand(owner, panel, entry) {
    const { node, widget } = entry;
    const from = widget.value;
    owner._openGalleryReplacer(node, widget, {
        onApplied: () => {
            markReplaced(widget, from, widget.value);
            noteFix(node, widget, from, widget.value);
            renderDoctorPage(owner, panel);
        },
    });
}

/** A model to handle: what it is on the left, its buttons on the right, or under it when they do not fit beside it. */
function problemRow(owner, panel, entry, downloads) {
    const row = el('div', `anomalous-scan-row anomalous-doctor-row is-${entry.state}`);
    const body = el('div', 'anomalous-doctor-body');
    const copy = el('div', 'anomalous-scan-row-copy');
    copy.append(
        title(entry),
        el('span', 'anomalous-scan-row-where', nodeLabel(entry)),
        el('span', 'anomalous-doctor-why', reason(entry)),
    );
    const actions = el('div', 'anomalous-scan-row-actions');
    const putFile = (labelKey, target) => button('anomalous-scan-row-btn is-main', t(labelKey), () => {
        if (!applyModelFix(entry, target)) void anomalousAlert(t('doctorChangedMeanwhile'), t('doctorChangedMeanwhileTitle'));
        renderDoctorPage(owner, panel);
    });
    const put = (labelKey) => putFile(labelKey, entry.target);
    const forget = (from) => button('anomalous-scan-row-btn', t('doctorForget'), async () => {
        await forgetChoice(from);
        renderDoctorPage(owner, panel);
    });
    if (entry.state === 'missing') {
        // Filled once its source is known (ui_model_download.js): its buttons here, what to know about it under the reason.
        const slot = el('span', 'anomalous-download-slot');
        const note = el('span', 'anomalous-download-hint');
        downloads.set(entry, { slot, note });
        copy.append(note);
        actions.append(slot);
    }
    if (entry.rememberedGone) copy.append(el('span', 'anomalous-doctor-why', t('doctorWhyRememberedGone', { file: entry.rememberedGone })));
    if (entry.suggested) {
        const { name, target } = entry.suggested;
        copy.append(el('span', 'anomalous-doctor-why', t(name ? 'doctorWhySuggestedNamed' : 'doctorWhySuggested', { name, file: target })));
    }
    if (entry.record || entry.local) copy.append(proof(entry));
    if (entry.state === 'fixable') actions.append(put('doctorPutIn'));
    if (entry.remembered) actions.append(putFile('doctorUseRemembered', entry.remembered));
    else if (entry.state === 'candidate') actions.append(put('doctorUseCandidate'));
    if (entry.suggested && !entry.remembered) actions.append(putFile('doctorUseSuggested', entry.suggested.target));
    if (entry.remembered || entry.rememberedGone) actions.append(forget(entry.value));
    if (entry.state !== 'fixable') {
        actions.append(button('anomalous-scan-row-btn', t('doctorPick'), () => pickByHand(owner, panel, entry)));
    }
    if (!['fixable', 'candidate', 'changed'].includes(entry.state)) {
        actions.append(button('anomalous-scan-row-btn', 'Civitai', () => openOnCivitai(entry)));
    }
    body.append(copy, actions);
    row.append(el('span', 'anomalous-scan-row-mark', MARKS[entry.state]), body);
    return row;
}

function simpleRow(entry, detail, action = null) {
    const row = el('div', 'anomalous-scan-row anomalous-doctor-row is-ready');
    const copy = el('div', 'anomalous-scan-row-copy');
    copy.append(el('span', 'anomalous-scan-row-name', fileName(entry.value)), el('span', 'anomalous-scan-row-where', nodeLabel(entry)));
    if (detail) copy.append(el('span', 'anomalous-doctor-why', detail));
    const body = action ? el('div', 'anomalous-doctor-body') : copy;
    if (action) {
        const actions = el('div', 'anomalous-scan-row-actions');
        actions.append(action);
        body.append(copy, actions);
    }
    row.append(el('span', 'anomalous-scan-row-mark', MARKS.ready), body);
    return row;
}

/** A model put in here: what the workflow said before, and whether it is the person's remembered choice (with Forget). */
function replacedRow(owner, panel, entry) {
    const from = originalValue(entry) || replacedFrom(entry.widget);
    const pick = rememberedFor(from);
    if (!pick || pick.to !== entry.value) return simpleRow(entry, t('doctorWas', { file: replacedFrom(entry.widget) }));
    return simpleRow(entry, t('doctorWasChoice', { file: from }), button('anomalous-scan-row-btn', t('doctorForget'), async () => {
        await forgetChoice(from);
        renderDoctorPage(owner, panel);
    }));
}

function card(title, rows) {
    const box = el('div', 'anomalous-scan-card');
    const list = el('div', 'anomalous-scan-rows');
    list.append(...rows);
    box.append(el('div', 'anomalous-scan-card-title', title), list);
    return box;
}

/** The node types the canvas uses and this ComfyUI lacks, each with a way to get it. */
function nodesCard(owner, types) {
    const box = el('div', 'anomalous-scan-card');
    const note = el('p', 'anomalous-scan-note is-warn');
    note.setAttribute('role', 'status');
    note.hidden = true;
    const say = (text) => {
        note.textContent = text;
        note.hidden = false;
    };
    box.append(el('div', 'anomalous-scan-card-title', t('tplNodesMissing', { count: types.length })),
        el('p', 'anomalous-tpl-section-hint', t('tplNodesHint')), missingNodesList(types, owner, say), note);
    return box;
}

/** Models the workflow carries a hash for may be among the files no scan has hashed yet. */
async function scanHint(owner, entries) {
    if (!entries.some(entry => entry.state === 'missing' && entry.record?.hash)) return null;
    const summary = await fetch('/anomalous/scan_summary').then(res => (res.ok ? res.json() : null)).catch(() => null);
    if (!summary?.new) return null;
    const box = el('div', 'anomalous-scan-card');
    box.append(
        el('p', 'anomalous-scan-note is-warn', t('doctorScanHint', { count: summary.new })),
        button('anomalous-scan-secondary anomalous-doctor-to-scan', t('doctorToScan'), () => owner.openScanPage()),
    );
    return box;
}

/** Checks the open workflow and renders the page into `panel`; `refresh` reloads the model lists first. */
export async function renderDoctorPage(owner, panel, { refresh = false, checked = null } = {}) {
    const current = currentOpening();
    const token = (panel._doctorRender = (panel._doctorRender || 0) + 1);
    if (refresh || !panel.firstChild) {
        const waiting = el('div', 'anomalous-scan-page');
        waiting.append(el('p', 'anomalous-scan-muted', t('doctorChecking')));
        panel.replaceChildren(waiting);
    }
    const entries = checked || await checkWorkflowModels({ refresh, current }).then(rows => withMemory(rows, current));
    if (!current() || token !== panel._doctorRender) return;
    if (!checked) updateDoctorBanner(owner, entries);
    const hint = await scanHint(owner, entries);
    if (!current() || token !== panel._doctorRender || panel.style.display === 'none') return;

    const problems = entries.filter(entry => isProblem(entry) || entry.state === 'changed')
        .sort((a, b) => rank(a) - rank(b) || (b.via === 'name-size') - (a.via === 'name-size'));
    const fixable = entries.filter(entry => entry.state === 'fixable');
    const here = entries.filter(entry => entry.state === 'ready' || entry.state === 'changed');
    const replaced = here.filter(entry => replacedFrom(entry.widget));

    // First what it found, in one sentence, and what can be done at once; then the models to handle; the
    // explanations last (the page title already says what this page is).
    const page = el('div', 'anomalous-scan-page anomalous-doctor-page');
    const missing = entries.filter(isProblem).length - fixable.length;
    const nodes = missingNodeTypes(app.graph?.serialize?.());
    const said = el('p', `anomalous-doctor-verdict${missing || nodes.length ? ' is-bad' : fixable.length ? ' is-new' : ' is-ok'}`,
        verdict(entries, here.length, fixable.length, missing, nodes));
    said.setAttribute('role', 'status');
    page.append(said);

    const actions = el('div', 'anomalous-scan-actions');
    if (fixable.length) {
        actions.append(button('anomalous-scan-primary', t('doctorPutInAll', { count: fixable.length }), () => {
            fixWorkflowModels(fixable);
            renderDoctorPage(owner, panel);
        }));
    }
    // A file of the same name (and maybe size): each still the person's choice, made here for all of them at once.
    const likely = entries.filter(entry => entry.state === 'candidate' && ['name', 'name-size'].includes(entry.via) && !entry.remembered);
    if (likely.length > 1) {
        const all = button('anomalous-scan-secondary', t('doctorUseLikely', { count: likely.length }), () => {
            putInAll(likely);
            renderDoctorPage(owner, panel);
        });
        all.title = t('doctorUseLikelyHint');
        actions.append(all);
    }
    actions.append(button('anomalous-scan-secondary', t('doctorRecheck'), () => renderDoctorPage(owner, panel, { refresh: true })),
        button('anomalous-scan-secondary', t('doctorSources'), () => owner.showModelSources('workflow')));
    page.append(actions);
    const sync = syncBar(owner, () => renderDoctorPage(owner, panel, { checked: entries }));
    if (sync) page.append(sync);

    if (nodes.length) page.append(nodesCard(owner, nodes));
    const downloads = new Map();
    if (problems.length) page.append(card(t('doctorToHandle'), problems.map(entry => problemRow(owner, panel, entry, downloads))));
    if (hint) page.append(hint);
    if (replaced.length) {
        page.append(card(t('doctorReplaced'), replaced.map(entry => replacedRow(owner, panel, entry))));
    }
    const ready = here.filter(entry => entry.state === 'ready' && !replacedFrom(entry.widget));
    if (ready.length) {
        const fold = el('details', 'anomalous-scan-advanced');
        const list = el('div', 'anomalous-scan-rows');
        list.append(...ready.map(entry => simpleRow(entry)));
        fold.append(el('summary', '', t('doctorHereList', { count: ready.length })), list);
        page.append(fold);
    }
    if (entries.some(isProblem)) page.append(el('p', 'anomalous-scan-muted anomalous-doctor-how', t('doctorHowItWorks')));
    panel.replaceChildren(page);
    fillDownloads(owner, panel, downloads, actions, () => renderDoctorPage(owner, panel))
        .catch(error => console.warn('[AMB] Doctor: downloads unavailable.', error));
}

/** The rail's doctor button, Home's card and the canvas banner's "Show". */
export function openDoctorPage(owner) {
    owner.enterToolPage?.('doctor');
    owner.hideAllPanels();
    owner.doctorPanel.style.display = 'flex';
    renderDoctorPage(owner, owner.doctorPanel, { refresh: true });
}
