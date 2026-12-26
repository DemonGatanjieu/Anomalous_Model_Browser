/** Current node's saved parameter sets, grouped by slot, shown as cards or side by side.
 * Both views use describeSet for conclusions and explicit undoable actions. A node that is all prompt
 * (`ctx.prose`) lists saved prompts instead, the Prompts page's too (node_prompt_cards.js): cards with
 * their words, no conclusion and no table.
 */

import { isVideoCover, mountCover } from './ui_model_cover.js';
import { describeCurrentNode, describeEntryContext, evaluateContextFit, factualParamNote, readCanvasNodeContext } from './node_context.js';
import { outputQuery, setMedia } from './node_parameter_media.js';
import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { translate as t } from './locales.js';
import { anomalousConfirm, anomalousPrompt } from './ui_dialog.js';
import { showApplyReceipt } from './ui_apply_receipt.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { openParamCompare } from './ui_param_compare.js';
import { openPopupMenu } from './ui_popup_menu.js';
import {
    appliedState, applyParameterChanges, bySlot, closestSet, deleteSavedValues, isAppliedEntry, loadParameterSets, loadSetPictures,
    describeSet, groupBySet, parameterLabel, parameterRows, rememberApplied, restoreApplied, saveNodeParameters,
} from './node_parameter_sets.js';
import { modelIndex, onModelNamesChange, versionChange } from './model_names.js';
import { icon, parameterRow, historyChangeText, shown } from './ui_node_param_rows.js';
import { promptBoxes, promptMark, wiredRole } from './prompt_boxes.js';
import { workflowKey } from './canvas_undo.js';
import { button, el } from './ui_dom.js';

const SEARCH_FROM = 6; // entries before a search box is worth showing
const PAGE = 20; // cards drawn at once
const VIEW_KEY = 'anomalous_node_params_view'; // 'cards' | 'table', this browser's choice
const ROLE_KEYS = { positive: 'recipePromptRolePositive', negative: 'recipePromptRoleNegative', both: 'recipePromptRoleBoth' };
const ONLY_KEY = 'anomalous_node_params_only_v2'; // '1' when this browser shows only the values that differ
const SHOWN_SINCE = 3; // changes named in the line on top; the rest are counted
const CHANNELS = ['workflow', 'combo', 'picture', 'prompt', 'saved'];
const ALT_KEYS = { recipe: 'currentNodeAltWorkflow', combo: 'currentNodeAltCombo', material: 'currentNodeAltSaved' };

/** "10月3日" (with the year when it is not this one); '' without a time. */
function dayOf(stamp) {
    if (!stamp) return '';
    const date = new Date(stamp < 1e12 ? stamp * 1000 : stamp);
    if (Number.isNaN(date.getTime())) return '';
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return date.toLocaleDateString(undefined, sameYear ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' });
}

/** "今天 10:32", or the day and the time. */
function whenOf(stamp) {
    const date = new Date(stamp);
    if (Number.isNaN(date.getTime())) return '';
    const time = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    return date.toDateString() === new Date().toDateString() ? t('currentNodeToday', { time }) : `${dayOf(stamp)} ${time}`;
}

/** "cfg 5 → 6、步数 15 → 20 等 2 项". */
function changesText(changes, from, to, models = null) {
    const named = changes.slice(0, SHOWN_SINCE).map(change => historyChangeText(models, change, from, to));
    const text = named.join(t('modelSourceListSep'));
    return changes.length > SHOWN_SINCE ? `${text} ${t('currentNodeAppliedMore', { count: changes.length - SHOWN_SINCE })}` : text;
}

/** Shows a recipe's details on one of its parameter sets. */
function openSet(owner, source) {
    // Opening goes to the Workflows page at once (which forgets any state to return to), then reads the recipe.
    const opening = owner.openRecipeByFilename(source.recipeFile);
    owner.recipeReturnState = { activeTab: 'set', filename: source.setFile };
    return opening;
}

/** Shows a saved prompt on the Prompts page. */
async function openCard(owner, filename) {
    const { showSavedPrompt } = await import('./ui_prompt_source_deck.js');
    showSavedPrompt(filename);
    void owner.openPromptStudio();
}

/**
 * Compares `node` with the entry's values, that node alone: a copy of it holding those values
 * and nothing wired, under the node's id so the two pair.
 */
function compareWithCanvas(entry, node) {
    const copy = node.serialize();
    copy.widgets_values = entry.values.map((value, index) => value ?? copy.widgets_values?.[index]); // a combo may not hold every box
    copy.inputs = (copy.inputs || []).map(input => ({ ...input, link: null }));
    copy.outputs = (copy.outputs || []).map(output => ({ ...output, links: [] }));
    openParamCompare({ workflow: { nodes: [copy], links: [], groups: [] }, label: entry.name }, { canvas: true }, { nodeId: node.id });
}

/** The channel a source came by. */
const channelOf = source => (source.kind === 'recipe' ? 'workflow' : ['combo', 'prompt'].includes(source.kind) ? source.kind : source.image ? 'picture' : 'saved');

/** A source for its chip's list ({label, title, run}: the name alone, the channel being known, in full, and where a press goes; no run for values saved here). */
function sourceAction(source, pictures, owner) {
    const day = dayOf(source.timestamp);
    const count = pictures[source.signature]?.count;
    const said = text => [text, count ? t('currentNodeSetPictures', { count }) : '', day].filter(Boolean).join(' · ');
    if (source.kind === 'recipe') {
        const name = source.setName && source.setName !== source.label ? `${source.label} / ${source.setName}` : source.label;
        return { label: said(name), title: said(t('currentNodeFromSet', { recipe: name })), run: source.setFile && source.recipeFile ? () => openSet(owner, source) : null };
    }
    if (source.kind === 'combo') {
        return { label: said(source.label), title: said(t('currentNodeFromCombo', { name: source.label })), run: () => owner.openComboByFilename(source.filename) };
    }
    if (source.kind === 'prompt') {
        return { label: said(source.label), title: said(t('currentNodeFromPrompt', { name: source.label })), run: () => openCard(owner, source.filename) };
    }
    if (source.image) {
        const name = source.image.filename.replace(/\.[^.]+$/, '');
        return { label: said(name), title: said(t('currentNodeFromPicture', { name })), run: () => owner.showGalleryViewer?.(`/view?${outputQuery(source.image)}&type=output`) };
    }
    const name = said(source.origin === 'canvas_node' ? t('currentNodeFromHere') : source.label);
    return { label: name, title: name, run: null };
}

/** The sources of a channel as one chip: a press goes to the one there is, or lists them. `named`: the workflow's name, where the card does not say it. */
function sourceChip(channel, actions, count, named) {
    const several = actions.length > 1;
    const goes = actions.some(action => action.run);
    const label = named ? t('currentNodeOfWorkflow', { name: named }) : t(`currentNodeChannel_${channel}${count > 1 ? 'Many' : ''}`, { count });
    const chip = el(goes ? 'button' : 'span', 'anomalous-node-param-source');
    chip.append(el('span', '', label));
    const names = actions.map(action => action.title).join('\n');
    if (!goes) { chip.title = names; return chip; }
    const hint = t(`currentNodeView_${channel}`);
    chip.title = `${hint}\n${names}`;
    chip.type = 'button';
    if (several) chip.setAttribute('aria-haspopup', 'menu');
    chip.append(el('span', 'anomalous-node-param-source-go', several ? '▾' : '›'));
    chip.onclick = () => (several ? openPopupMenu(chip, [{ heading: hint }, ...actions]) : actions[0].run());
    return chip;
}

/** Where the entry's values came from: a chip per channel. */
function sourceChips(entry, ctx) {
    const row = el('div', 'anomalous-node-param-sources');
    const seen = new Set();
    const sources = entry.sources.filter((source) => {
        const id = [source.kind, source.recipeFile, source.setFile || source.filename || source.label].join('|');
        return !seen.has(id) && seen.add(id);
    });
    for (const channel of CHANNELS) {
        const group = sources.filter(source => channelOf(source) === channel);
        if (!group.length) continue;
        const actions = group.map(source => sourceAction(source, ctx.pictures, ctx.owner));
        const count = new Set(group.map(source => source.recipeFile || source.filename || source.label)).size;
        const named = channel === 'workflow' && count === 1 && !entry.name.startsWith(group[0].label) ? group[0].label : '';
        row.append(sourceChip(channel, actions, count, named));
    }
    return row;
}

/** Puts `made` into the node; with `entry` (and its `rows`), remembers it as the set last put in, until undone. */
function applyChanges(node, made, receiptHost, redraw, entry = null, rows = []) {
    try {
        const result = applyParameterChanges(app, node, made);
        const previous = entry ? rememberApplied(app, node, entry, [
            ...rows.filter(row => row.status === 'same'), ...made.map(row => ({ ...row, status: 'change' })),
        ]) : null;
        showApplyReceipt(receiptHost, {
            undo() {
                result.undo();
                if (entry) restoreApplied(app, node, previous);
                redraw();
            },
        }, node);
        redraw();
    } catch (error) {
        showWorkbenchToast(t(error.message) === error.message ? t('materialApplyFailed') : t(error.message));
    }
}

/** Use the same write plan in cards, alternatives and the table. */
function actionButtons(node, entry, rows, plan, ctx, alternate = false) {
    return plan.actions.map((action, index) => {
        const label = ctx.prose && action.rows.length ? t('currentNodeUsePrompt')
            : alternate && plan.actions.length === 1 && action.rows.length === plan.differences.length ? t('currentNodeAltUse') : action.label;
        const btn = button(`anomalous-node-btn${index || alternate ? '' : ' is-main'}`, label,
            () => applyChanges(node, action.rows, ctx.section, ctx.redraw, entry, rows));
        btn.disabled = !action.rows.length;
        return btn;
    });
}

function contextPlan(node, entry, rows, ctx) {
    const plan = describeSet(node, rows, ctx.models);
    const conflict = ctx.fits.get(entry)?.summary;
    const original = describeEntryContext(ctx.current, entry.context, ctx.models, entry.sourceType, node.type);
    const note = factualParamNote(node, rows, ctx.current, entry.context);
    if (conflict) { plan.conclusion = conflict; plan.status = 'warning'; }
    // Used with the model and stage the node has now, or a prompt, which its words tell: nothing to say.
    const known = original === describeEntryContext(ctx.current, ctx.current, ctx.models, node.type, node.type);
    plan.contextLine = ctx.prose ? '' : entry.sourceType && entry.sourceType !== node.type ? original : note || (conflict || known ? '' : original);
    return plan;
}

function alternateList(node, alternates, ctx) {
    const box = el('details', 'anomalous-node-param-alts');
    const first = alternates[0];
    const label = t(ALT_KEYS[first.kind], { count: alternates.length });
    box.append(el('summary', '', first.title ? t('currentNodeAltTitle', { label, title: first.title }) : label));
    for (const { entry, title } of alternates) {
        const rows = parameterRows(node, entry.values);
        const plan = contextPlan(node, entry, rows, ctx);
        const line = el('div', 'anomalous-node-param-alt');
        line.append(el('strong', '', title || entry.name), ...(plan.contextLine ? [el('small', '', plan.contextLine)] : []), ...(ctx.prose && plan.differences.length ? [] : [el('span', '', plan.conclusion)]),
            ...plan.differences.map(row => parameterRow(row, ctx.models, ctx.texts)), ...actionButtons(node, entry, rows, plan, ctx, true));
        box.append(line);
    }
    return box;
}

/** The picture of a set, null for one without. */
function entryThumb(entry, rows, ctx, className) {
    const media = setMedia(rows, entry, ctx.pictures, ctx.models);
    if (!media.length) return null;
    const thumb = button(className);
    function draw(index) {
        const item = media[index];
        if (!item) { thumb.remove(); return; }
        thumb.title = t('currentNodeViewMedia', { name: item.title });
        thumb.onclick = () => ctx.owner.showGalleryViewer(item.full, isVideoCover(item.full));
        thumb.replaceChildren();
        mountCover(thumb, item.full, { imageUrl: item.thumb, fallback: () => draw(index + 1) });
    }
    draw(0);
    return thumb;
}

/** A set's name without the node's, which is the one selected. */
function nameOf(entry, node) {
    const end = [node.type, node.title, node.constructor?.title].find(name => name && entry.name.endsWith(` · ${name}`));
    return end ? entry.name.slice(0, -end.length - 3) : entry.name;
}

function entryCard(node, entry, ctx, alternates = []) {
    const rows = parameterRows(node, entry.values);
    const plan = contextPlan(node, entry, rows, ctx);
    const compact = !plan.differences.length && (ctx.onlyDiff || ctx.prose);
    const card = el('div', `anomalous-node-param${compact ? ' is-compact' : ''}`);
    const thumb = entryThumb(entry, rows, ctx, 'anomalous-node-param-thumb');
    const main = el('div', 'anomalous-node-param-main');
    const head = el('div', 'anomalous-node-param-head');
    const name = el('strong', 'anomalous-node-param-name', nameOf(entry, node));
    name.title = entry.name;
    head.append(name);
    if (ROLE_KEYS[entry.role] && entry.role !== ctx.place.role) head.append(el('span', `anomalous-node-param-role is-${entry.role}`, t(ROLE_KEYS[entry.role])));
    if (isAppliedEntry(entry, ctx.applied?.record)) head.append(el('span', 'anomalous-node-param-last', t('currentNodeLastBadge')));
    const day = dayOf(entry.timestamp);
    if (day) head.append(el('span', 'anomalous-node-param-day', day));
    main.append(head, sourceChips(entry, ctx));
    if (plan.contextLine) main.append(el('small', 'anomalous-node-context', plan.contextLine));
    // The rows below say it already when they are all there is: values put in.
    const plain = plan.status !== 'warning' && plan.differences.length && plan.differences.every(row => row.status === 'change');
    if (!plain || !(ctx.onlyDiff || ctx.prose)) {
        const conclusion = el('strong', `anomalous-node-param-conclusion${plan.status === 'warning' ? ' is-warning' : ''}`);
        if (plan.status) conclusion.append(icon(plan.status));
        conclusion.append(el('span', '', plan.conclusion));
        main.append(conclusion);
    }
    const visible = ctx.onlyDiff || ctx.prose ? plan.differences : rows;
    if (visible.length) {
        const list = el('div', 'anomalous-node-param-rows');
        list.append(...visible.map(row => parameterRow(row, ctx.models, ctx.texts)));
        main.append(list);
    }
    const actions = el('div', 'anomalous-node-param-actions');
    actions.append(...actionButtons(node, entry, rows, plan, ctx));
    if (plan.differences.length) actions.append(button('anomalous-node-btn', t('currentNodeCompare'), () => compareWithCanvas(entry, node), t('currentNodeCompareHint')));
    // Values saved here or kept from images can be deleted; a recipe's sets belong to the recipe.
    const saved = [...new Set(entry.sources.filter(source => source.kind === 'material' && source.filename).map(source => source.filename))];
    if (saved.length) actions.append(button('anomalous-node-btn is-delete', t('currentNodeDelete'), () => ctx.remove(entry, saved)));
    if (actions.firstChild) main.append(actions);
    card.append(...(thumb ? [thumb] : []), main);
    if (alternates.length) card.append(alternateList(node, alternates, ctx));
    return card;
}

/**
 * Side by side: a column for now and for each set, a row per value in the node's order, each
 * cell marked like the cards' rows; with "Only differences", the rows where every set agrees step out.
 */
function entryTable(node, entries, ctx) {
    const sets = entries.map(entry => {
        const values = parameterRows(node, entry.values);
        return { entry, values, plan: contextPlan(node, entry, values, ctx), rows: new Map(values.map(row => [row.index, row])) };
    });
    const indexes = [...new Set(sets.flatMap(set => (ctx.onlyDiff ? set.plan.differences : set.values).map(row => row.index)))]
        .sort((a, b) => a - b);
    const wrap = el('div', 'anomalous-node-param-table-wrap');
    const table = el('table', 'anomalous-node-param-table');
    const head = el('tr');
    head.append(el('th', ''), el('th', 'is-now', t('currentNodeNow')));
    for (const { entry, values, plan } of sets) {
        const cell = el('th');
        const thumb = entryThumb(entry, values, ctx, 'anomalous-node-param-table-thumb');
        cell.append(...(thumb ? [thumb] : []), el('span', 'anomalous-node-param-table-name', nameOf(entry, node)));
        if (isAppliedEntry(entry, ctx.applied?.record)) cell.append(el('span', 'anomalous-node-param-last', t('currentNodeLastBadge')));
        if (plan.contextLine) cell.append(el('small', 'anomalous-node-context', plan.contextLine));
        if (ctx.fits.get(entry)?.summary) cell.append(el('small', 'anomalous-node-context', plan.conclusion));
        cell.title = [entry.name, plan.contextLine, plan.conclusion].filter(Boolean).join('\n');
        head.append(cell);
    }
    table.append(head);
    for (const index of indexes) {
        const widget = node.widgets?.[index];
        const tr = el('tr');
        const now = el('td', 'is-now', shown(ctx.models, widget?.value));
        now.title = String(widget?.value ?? '');
        tr.append(el('td', 'anomalous-node-param-label', parameterLabel(widget?.label || widget?.name || `#${index}`)), now);
        for (const { rows } of sets) {
            const row = rows.get(index);
            const versions = row && versionChange(ctx.models, row.from, row.to);
            const cell = el('td', row ? `is-${row.status}` : 'is-none', !row ? '—'
                : versions ? t('modelVersionChange', versions) : shown(ctx.models, row.to));
            if (row) cell.title = String(row.to);
            tr.append(cell);
        }
        table.append(tr);
    }
    const foot = el('tr', 'anomalous-node-param-table-foot');
    foot.append(el('td'), el('td'));
    for (const { entry, values, plan } of sets) {
        const cell = el('td');
        cell.append(...actionButtons(node, entry, values, plan, ctx));
        foot.append(cell);
    }
    if (foot.querySelector('button')) table.append(foot);
    wrap.append(table);
    if (!indexes.length) wrap.append(el('p', 'anomalous-node-muted', t('currentNodeAllSame')));
    return wrap;
}

/**
 * The line on top: the set last put into this node and what changed since (Put back puts
 * those back); without one, the set the values match or come closest to. Null for neither.
 */
function historyLine(node, entries, ctx) {
    const line = el('div', 'anomalous-node-param-history');
    line.append(icon('history'));
    const state = ctx.applied;
    if (state) {
        const { record, changed } = state;
        line.append(el('span', 'anomalous-node-param-history-main', t('currentNodeAppliedLast', { name: record.name, when: whenOf(record.at) })));
        line.append(el('span', `anomalous-node-param-history-note${changed.length ? '' : ' is-same'}`,
            changed.length ? t('currentNodeAppliedChanged', { changes: changesText(changed, 'from', 'to', ctx.models) }) : t('currentNodeAppliedSame')));
        if (changed.length) {
            const back = changed.map(change => ({ index: change.index, label: change.label, from: change.to, to: change.from, keep: '' }));
            line.append(button('anomalous-node-param-link', t('currentNodeAppliedRestore'), () => applyChanges(node, back, ctx.section, ctx.redraw)));
        }
        return line;
    }
    const near = closestSet(node, entries, 3, ctx.place);
    if (!near) return null;
    const { entry, changes, models } = near;
    const differences = [...changes, ...models];
    const text = differences.length
        ? t('currentNodeClosest', { name: nameOf(entry, node), changes: changesText(differences, 'from', 'to', ctx.models) })
        : t('currentNodeMatches', { name: nameOf(entry, node) });
    line.append(el('span', 'anomalous-node-param-history-main', text));
    return line;
}

function readView() {
    try { return localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'cards'; } catch { return 'cards'; }
}

function keepView(view) {
    try { localStorage.setItem(VIEW_KEY, view); } catch { /* the choice is only a convenience */ }
}

function readOnly() {
    try { return localStorage.getItem(ONLY_KEY) !== '0'; } catch { return true; }
}

function keepOnly(only) {
    try { localStorage.setItem(ONLY_KEY, only ? '1' : '0'); } catch { /* the choice is only a convenience */ }
}

/** A row of choices as a radio group of pills: [[value, label key]], the one on, and what a press does. */
function pills(choices, on, pick) {
    const group = el('div', 'anomalous-node-param-views');
    group.setAttribute('role', 'radiogroup');
    group.append(...choices.map(([value, label]) => {
        const choice = button(`anomalous-node-param-view${value === on ? ' is-on' : ''}`, t(label), () => pick(value));
        choice.setAttribute('role', 'radio');
        choice.setAttribute('aria-checked', String(value === on));
        return choice;
    }));
    return group;
}

/** The boxes of `node` that hold a prompt (`texts`, their indexes), and whether it has nothing else (`prose`). */
function promptParts(node) {
    const texts = new Set(promptBoxes(node, { fed: true }).map(box => box.index));
    return { texts, prose: texts.size > 0 && node.widgets.every((widget, index) => texts.has(index) || widget.type === 'button') };
}

/** Appends the section of the values saved for `node`'s type to `container` and loads them; not for prompts that all come by a link. */
export function renderNodeParameters(node, container, owner, identity) {
    const { texts, prose } = promptParts(node);
    if (prose && !promptBoxes(node).length) return;
    const section = el('section', 'anomalous-node-section anomalous-node-params');
    const head = el('div', 'anomalous-node-section-head');
    const views = el('div', 'anomalous-node-param-viewbox');
    const filter = el('div', 'anomalous-node-param-filterbox');
    const find = el('div', 'anomalous-node-param-find');
    const search = el('input', 'anomalous-node-param-search');
    search.type = 'search';
    search.placeholder = t('currentNodeSearch');
    search.setAttribute('aria-label', search.placeholder);
    search.hidden = true;
    find.append(filter, search);
    const list = el('div', 'anomalous-node-param-list');
    list.append(el('p', 'anomalous-node-muted', t('loading')));
    section.append(head, find, list);
    container.append(section);

    let entries = [];
    let limit = PAGE;
    let view = prose ? 'cards' : readView();
    // Where the node sits, so sets saved from a node in its place come first (node_parameter_sets.js slotRank).
    const place = { type: node.type, title: node.title || '', id: node.id, role: promptMark(node) || wiredRole(node).role, workflow: workflowKey(app) };
    const ctx = {
        owner, section, place, texts, prose, models: null, pictures: {}, onlyDiff: readOnly(), applied: null,
        current: readCanvasNodeContext(node.graph || app.graph, node), fits: new Map(),
        redraw: () => refresh(), remove: (entry, files) => remove(entry, files),
    };
    const refresh = () => {
        ctx.current = readCanvasNodeContext(node.graph || app.graph, node);
        ctx.place.role = ctx.current.promptRole || wiredRole(node).role;
        draw();
    };
    const signal = owner.assistantHistoryRequest?.signal;
    const stopNames = onModelNamesChange(() => (section.isConnected ? draw() : stopNames()));
    signal?.addEventListener('abort', stopNames, { once: true });
    let frame = 0;
    api.addEventListener('graphChanged', () => {
        if (frame || !section.getClientRects().length) return;
        frame = requestAnimationFrame(() => { frame = 0; if (section.isConnected) refresh(); });
    }, { signal });
    let otherOpen = false;
    const paintViews = () => {
        views.hidden = prose || entries.length < 2;
        views.replaceChildren(pills([['cards', 'currentNodeViewCards'], ['table', 'currentNodeViewTable']], view, name => {
            view = name;
            keepView(name);
            draw();
        }));
        filter.hidden = prose || !entries.length;
        filter.replaceChildren(pills([[true, 'currentNodeFilterDiff'], [false, 'currentNodeFilterAll']], ctx.onlyDiff, only => {
            ctx.onlyDiff = only;
            keepOnly(only);
            draw();
        }));
    };
    const draw = () => {
        ctx.applied = appliedState(app, node);
        const query = search.value.trim().toLowerCase();
        if (identity) {
            identity.textContent = describeCurrentNode(ctx.current, ctx.models);
            identity.title = identity.textContent;
            identity.hidden = !identity.textContent;
        }
        ctx.fits = new Map(entries.map(entry => [entry, evaluateContextFit(ctx.current, entry.context, ctx.models, node)]));
        const ordered = bySlot(ctx.place, entries, prose ? undefined : ctx.fits); // prompts suit any model: the newest first
        const fit = ordered.filter(entry => ctx.fits.get(entry).tier === 'fit');
        const others = ordered.filter(entry => ctx.fits.get(entry).tier === 'other');
        const matches = entry => !query || [entry.name, entry.sourceType, describeEntryContext(ctx.current, entry.context, ctx.models, entry.sourceType, node.type),
            ctx.fits.get(entry).summary, ...entry.sources.flatMap(source => [source.label, source.image?.filename])].join(' ').toLowerCase().includes(query);
        const primary = fit.filter(matches), other = others.filter(matches);
        search.hidden = entries.length < SEARCH_FROM && !others.length;
        paintViews();
        find.hidden = filter.hidden && search.hidden;
        const history = historyLine(node, fit, ctx);
        const top = history ? [history] : [];
        const render = (sets) => {
            if (view === 'table' && entries.length >= 2) return [entryTable(node, sets, ctx)];
            const groups = groupBySet(sets);
            const cards = groups.slice(0, limit).map(({ entry, alternates }) => entryCard(node, entry, ctx, alternates));
            if (groups.length > limit) cards.push(button('anomalous-node-btn is-more', t('currentNodeMore', { count: groups.length - limit }), () => { limit += PAGE; draw(); }));
            return cards;
        };
        if (primary.length) top.push(...render(primary));
        if (other.length && fit.length) {
            const fold = el('details', 'anomalous-node-param-alts');
            const reasons = [...new Set(other.flatMap(entry => ctx.fits.get(entry).reasons))].map(key => t('nodeCtxGroup_' + key)).join(t('modelSourceListSep'));
            fold.append(el('summary', '', t('nodeCtxOtherReasons', { reasons, count: other.length })));
            const contents = el('div', 'anomalous-node-param-list');
            fold.append(contents);
            fold.open = Boolean(query) || otherOpen;
            const fill = () => { if (fold.open && !contents.childElementCount) contents.append(...render(other)); };
            fill();
            fold.ontoggle = () => { if (!query && fold.isConnected) otherOpen = fold.open; fill(); };
            top.push(fold);
        } else if (other.length) top.push(el('p', 'anomalous-node-muted', t('nodeCtxOtherOnly')), ...render(other));
        if (!primary.length && !other.length) top.push(el('p', 'anomalous-node-muted', t(entries.length ? 'currentNodeNoMatch' : prose ? 'currentNodeNoPrompts' : 'currentNodeNoSets')));
        list.replaceChildren(...top);
    };
    search.oninput = () => { limit = PAGE; draw(); };

    const load = async () => {
        const run = (section._load = (section._load || 0) + 1);
        try {
            const [loaded, models] = await Promise.all([
                loadParameterSets(node.type, { signal, boxes: (node.widgets || []).map(widget => widget.name) }),
                modelIndex().catch(() => null), // without it, model values show by their file names
            ]);
            const all = prose ? await (await import('./node_prompt_cards.js')).withSavedPrompts(loaded, promptBoxes(node, { fed: true }), signal) : loaded;
            if (run !== section._load || !section.isConnected) return;
            entries = all;
            ctx.models = models;
            draw();
            // The pictures made with the sets' values come after: one pass over the recent outputs.
            const pictures = await loadSetPictures(loaded, { signal });
            if (run !== section._load || !section.isConnected || !Object.keys(pictures).length) return;
            ctx.pictures = pictures;
            draw();
        } catch (error) {
            if (run === section._load) list.replaceChildren(el('p', 'anomalous-node-muted is-error', t('currentNodeLoadFailed')));
        }
    };

    const remove = async (entry, filenames) => {
        if (!await anomalousConfirm(t('currentNodeDeleteConfirm', { name: entry.name }), t('currentNodeDelete'), { okLabel: t('currentNodeDelete') })) return;
        try {
            for (const filename of filenames) await deleteSavedValues(filename);
        } catch (error) {
            showWorkbenchToast(t('currentNodeDeleteFailed'));
        }
        if (section.isConnected) load();
    };

    const saveLabel = t(prose ? 'currentNodeSavePrompt' : 'currentNodeSaveNow');
    /** A prompt is saved where the Prompts page keeps its own, to be found on both. */
    const savePrompt = async () => {
        const { promptPairOf, savePromptPair } = await import('./node_prompt_cards.js');
        const pair = promptPairOf(promptBoxes(node));
        if (!pair) { await saveValues(); return; }
        if (!pair.title) { showWorkbenchToast(t('currentNodePromptNothing')); return; }
        const asked = await anomalousPrompt(t('currentNodePromptSaveName'), pair.title, saveLabel);
        if (asked === null) return;
        const name = asked.trim() || pair.title;
        try {
            const result = await savePromptPair({ ...pair, name });
            showWorkbenchToast(t(result.status === 'duplicate' ? 'promptStudioSavedBefore' : 'promptStudioSaved', { name: result.name || name }));
            if (section.isConnected) load();
        } catch {
            showWorkbenchToast(t('promptStudioSaveFailed'));
        }
    };
    const saveValues = async () => {
        const name = await anomalousPrompt(t('currentNodeSaveName'), node.title || node.type, saveLabel);
        if (name === null) return;
        try {
            const result = await saveNodeParameters(node, name || node.title || node.type);
            showWorkbenchToast(t(result.status === 'duplicate' ? 'currentNodeSavedBefore' : 'currentNodeSaved', { name: result.name }));
            if (section.isConnected) load();
        } catch (error) {
            showWorkbenchToast(t('currentNodeSaveFailed'));
        }
    };
    const tools = el('div', 'anomalous-node-param-tools');
    tools.append(views, button('anomalous-node-btn', saveLabel, prose ? savePrompt : saveValues));
    head.append(el('h3', '', t(prose ? 'currentNodeSavedPrompts' : 'currentNodeParams')), tools);
    views.hidden = true;
    find.hidden = true;
    if (identity) { identity.textContent = describeCurrentNode(ctx.current, null); identity.hidden = !identity.textContent; }
    load();
}
