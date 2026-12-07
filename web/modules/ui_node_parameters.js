/** Current node's saved parameter sets, grouped by slot, shown as cards or side by side.
 * Both views use describeSet for conclusions and explicit undoable actions.
 */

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
import { button, el, icon, parameterRow, rowChangeText, shown } from './ui_node_param_rows.js';
import { wiredRole } from './prompt_boxes.js';
import { workflowKey } from './canvas_undo.js';

const SEARCH_FROM = 6; // entries before a search box is worth showing
const VIEW_KEY = 'anomalous_node_params_view'; // 'cards' | 'table', this browser's choice
const ROLE_KEYS = { positive: 'recipePromptRolePositive', negative: 'recipePromptRoleNegative', both: 'recipePromptRoleBoth' };
const ONLY_KEY = 'anomalous_node_params_only_v2'; // '1' when this browser shows only the values that differ
const SHOWN_SINCE = 3; // changes named in the line on top; the rest are counted
const CHANNELS = ['workflow', 'combo', 'picture', 'saved'];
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
    const named = changes.slice(0, SHOWN_SINCE).map(change => `${change.label} ${rowChangeText(models, change, from, to)}`);
    const text = named.join(t('modelSourceListSep'));
    return changes.length > SHOWN_SINCE ? `${text} ${t('currentNodeAppliedMore', { count: changes.length - SHOWN_SINCE })}` : text;
}

const outputQuery = image => new URLSearchParams({ filename: image.filename, subfolder: image.subfolder || '' });

/** The entry's picture: the newest made with its values, else the one it was kept from; null for none. */
function pictureOf(entry, pictures) {
    for (const source of entry.sources) {
        const made = source.signature && pictures[source.signature]?.newest;
        if (made) return { thumb: `/anomalous/output_thumbnail?${outputQuery(made)}`, full: `/view?${outputQuery(made)}&type=output`, title: made.filename };
    }
    for (const source of entry.sources) {
        if (source.preview) return { thumb: source.preview, full: source.image ? `/view?${outputQuery(source.image)}&type=output` : source.preview, title: source.image?.filename || source.label };
        if (source.image) return { thumb: `/anomalous/output_thumbnail?${outputQuery(source.image)}`, full: `/view?${outputQuery(source.image)}&type=output`, title: source.image.filename };
    }
    return null;
}

/** Shows a recipe's details on one of its parameter sets. */
function openSet(owner, source) {
    // Opening goes to the Workflows page at once (which forgets any state to return to), then reads the recipe.
    const opening = owner.openRecipeByFilename(source.recipeFile);
    owner.recipeReturnState = { activeTab: 'set', filename: source.setFile };
    return opening;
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
const channelOf = source => (source.kind === 'recipe' ? 'workflow' : source.kind === 'combo' ? 'combo' : source.image ? 'picture' : 'saved');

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
    if (source.image) {
        const name = source.image.filename.replace(/\.[^.]+$/, '');
        return { label: said(name), title: said(t('currentNodeFromPicture', { name })), run: () => owner.showGalleryViewer?.(`/view?${outputQuery(source.image)}&type=output`) };
    }
    const name = said(source.origin === 'canvas_node' ? t('currentNodeFromHere') : source.label);
    return { label: name, title: name, run: null };
}

/** The sources of a channel as one chip: a press goes to the one there is, or lists them. */
function sourceChip(channel, actions) {
    const several = actions.length > 1;
    const goes = actions.some(action => action.run);
    const chip = el(goes ? 'button' : 'span', `anomalous-node-param-source is-${channel}`);
    chip.append(icon(channel), el('span', '', t(`currentNodeChannel_${channel}`)));
    if (several) chip.append(el('span', 'anomalous-node-param-source-count', String(actions.length)));
    chip.title = actions.map(action => action.title).join('\n');
    if (!goes) return chip;
    chip.type = 'button';
    chip.append(el('span', 'anomalous-node-param-source-go', several ? '▾' : '›'));
    chip.onclick = () => (several ? openPopupMenu(chip, actions) : actions[0].run());
    return chip;
}

/** Where the entry's values came from: a chip per channel, then the day. */
function sourceChips(entry, ctx) {
    const row = el('div', 'anomalous-node-param-sources');
    const seen = new Set();
    const sources = entry.sources.filter((source) => {
        const id = `${source.kind}|${source.setFile || source.filename || source.label}`;
        return !seen.has(id) && seen.add(id);
    });
    for (const channel of CHANNELS) {
        const actions = sources.filter(source => channelOf(source) === channel).map(source => sourceAction(source, ctx.pictures, ctx.owner));
        if (actions.length) row.append(sourceChip(channel, actions));
    }
    const day = dayOf(entry.timestamp);
    if (day) row.append(el('span', 'anomalous-node-param-day', day));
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
        const label = alternate && plan.actions.length === 1 && action.rows.length === plan.differences.length
            ? t('currentNodeAltUse') : action.label;
        const btn = button(index || alternate ? 'anomalous-node-param-secondary' : 'anomalous-node-param-apply', label,
            () => applyChanges(node, action.rows, ctx.section, ctx.redraw, entry, rows));
        btn.disabled = !action.rows.length;
        return btn;
    });
}

function alternateList(node, alternates, ctx) {
    const box = el('details', 'anomalous-node-param-alts');
    const first = alternates[0];
    const label = t(ALT_KEYS[first.kind], { count: alternates.length });
    box.append(el('summary', '', first.title ? t('currentNodeAltTitle', { label, title: first.title }) : label));
    for (const { entry, title } of alternates) {
        const rows = parameterRows(node, entry.values);
        const plan = describeSet(node, rows, ctx.models);
        const line = el('div', 'anomalous-node-param-alt');
        line.append(el('strong', '', title || entry.name), el('span', '', plan.conclusion),
            ...plan.differences.map(row => parameterRow(row, ctx.models)), ...actionButtons(node, entry, rows, plan, ctx, true));
        box.append(line);
    }
    return box;
}

function entryCard(node, entry, ctx, alternates = []) {
    const rows = parameterRows(node, entry.values);
    const plan = describeSet(node, rows, ctx.models);
    const compact = !plan.differences.length && ctx.onlyDiff;
    const card = el('div', `anomalous-node-param${compact ? ' is-compact' : ''}`);

    const top = el('div', 'anomalous-node-param-top');
    const picture = pictureOf(entry, ctx.pictures);
    if (picture) {
        const thumb = button('anomalous-node-param-thumb', undefined, () => ctx.owner.showGalleryViewer?.(picture.full));
        thumb.title = picture.title;
        const img = el('img');
        img.alt = '';
        img.loading = 'lazy';
        img.src = picture.thumb;
        img.onerror = () => thumb.replaceChildren(icon('picture'));
        thumb.append(img);
        top.append(thumb);
    } else {
        top.append(el('span', 'anomalous-node-param-thumb is-empty'));
        top.lastChild.append(icon(CHANNELS.find(channel => entry.sources.some(source => channelOf(source) === channel))));
    }
    const main = el('div', 'anomalous-node-param-main');
    const head = el('div', 'anomalous-node-param-head');
    const name = el('strong', 'anomalous-node-param-name', entry.name.endsWith(` · ${node.type}`) ? entry.name.slice(0, -node.type.length - 3) : entry.name);
    name.title = entry.name;
    head.append(name);
    if (ROLE_KEYS[entry.role]) head.append(el('span', `anomalous-node-param-role is-${entry.role}`, t(ROLE_KEYS[entry.role])));
    if (isAppliedEntry(entry, ctx.applied?.record)) head.append(el('span', 'anomalous-node-param-last', t('currentNodeLastBadge')));
    main.append(head, sourceChips(entry, ctx),
        el('strong', `anomalous-node-param-conclusion${plan.crossBase ? ' is-warning' : ''}`, plan.conclusion));
    top.append(main);
    card.append(top);

    const visible = ctx.onlyDiff ? plan.differences : rows;
    if (visible.length) {
        const list = el('div', 'anomalous-node-param-rows');
        list.append(...visible.map(row => parameterRow(row, ctx.models)));
        card.append(list);
    }
    const actions = el('div', 'anomalous-node-param-actions');
    actions.append(...actionButtons(node, entry, rows, plan, ctx));
    const compare = button('anomalous-node-param-secondary', t('currentNodeCompare'), () => compareWithCanvas(entry, node));
    compare.title = t('currentNodeCompareHint');
    actions.append(compare);
    // Values saved here or kept from images can be deleted; a recipe's sets belong to the recipe.
    const saved = [...new Set(entry.sources.filter(source => source.kind === 'material' && source.filename).map(source => source.filename))];
    if (saved.length) actions.append(button('anomalous-node-param-delete', t('currentNodeDelete'), () => ctx.remove(entry, saved)));
    if (compact) top.append(actions);
    else card.append(actions);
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
        return { entry, values, plan: describeSet(node, values, ctx.models), rows: new Map(values.map(row => [row.index, row])) };
    });
    const indexes = [...new Set(sets.flatMap(set => (ctx.onlyDiff ? set.plan.differences : set.values).map(row => row.index)))]
        .sort((a, b) => a - b);
    const wrap = el('div', 'anomalous-node-param-table-wrap');
    const table = el('table', 'anomalous-node-param-table');
    const head = el('tr');
    head.append(el('th', ''), el('th', 'is-now', t('currentNodeNow')));
    for (const { entry } of sets) {
        const cell = el('th');
        const picture = pictureOf(entry, ctx.pictures);
        const thumb = picture ? button('anomalous-node-param-table-thumb', undefined, () => ctx.owner.showGalleryViewer?.(picture.full))
            : el('span', 'anomalous-node-param-table-thumb is-empty');
        if (picture) {
            const img = el('img');
            img.alt = '';
            img.loading = 'lazy';
            img.src = picture.thumb;
            thumb.append(img);
        }
        cell.append(thumb, el('span', 'anomalous-node-param-table-name', entry.name));
        if (isAppliedEntry(entry, ctx.applied?.record)) cell.append(el('span', 'anomalous-node-param-last', t('currentNodeLastBadge')));
        cell.title = entry.name;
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
        ? t('currentNodeClosest', { name: entry.name, changes: changesText(differences, 'from', 'to', ctx.models) })
        : t('currentNodeMatches', { name: entry.name });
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

/** Appends the parameters section for `node` to `container` and loads its entries. */
export function renderNodeParameters(node, container, owner) {
    const section = el('section', 'anomalous-node-section anomalous-node-params');
    const head = el('div', 'anomalous-node-section-head');
    const views = el('div', 'anomalous-node-param-viewbox');
    const filter = el('div', 'anomalous-node-param-filterbox');
    const search = el('input', 'anomalous-node-param-search');
    search.type = 'search';
    search.placeholder = t('currentNodeSearch');
    search.setAttribute('aria-label', search.placeholder);
    search.hidden = true;
    const list = el('div', 'anomalous-node-param-list');
    list.append(el('p', 'anomalous-node-muted', t('loading')));
    section.append(head, filter, search, list);
    container.append(section);

    let entries = [];
    let view = readView();
    // Where the node sits, so sets saved from a node in its place come first (node_parameter_sets.js slotRank).
    const place = { type: node.type, title: node.title || '', id: node.id, role: wiredRole(node).role, workflow: workflowKey(app) };
    const ctx = {
        owner, section, place, models: null, pictures: {}, onlyDiff: readOnly(), applied: null,
        redraw: () => draw(), remove: (entry, files) => remove(entry, files),
    };
    const stopNames = onModelNamesChange(() => (section.isConnected ? draw() : stopNames()));
    const paintViews = () => {
        views.hidden = entries.length < 2;
        views.replaceChildren(pills([['cards', 'currentNodeViewCards'], ['table', 'currentNodeViewTable']], view, name => {
            view = name;
            keepView(name);
            draw();
        }));
        filter.hidden = !entries.length;
        filter.replaceChildren(pills([[true, 'currentNodeFilterDiff'], [false, 'currentNodeFilterAll']], ctx.onlyDiff, only => {
            ctx.onlyDiff = only;
            keepOnly(only);
            draw();
        }));
    };
    const draw = () => {
        ctx.applied = appliedState(app, node);
        const query = search.value.trim().toLowerCase();
        const listed = bySlot(ctx.place, entries).filter(entry => !query
            || `${entry.name} ${entry.sources.map(source => `${source.label} ${source.image?.filename || ''}`).join(' ')}`.toLowerCase().includes(query));
        search.hidden = entries.length < SEARCH_FROM;
        paintViews();
        const history = historyLine(node, entries, ctx);
        const top = history ? [history] : [];
        if (!listed.length) list.replaceChildren(...top, el('p', 'anomalous-node-muted', t(entries.length ? 'currentNodeNoMatch' : 'currentNodeNoSets')));
        else if (view === 'table' && entries.length >= 2) list.replaceChildren(...top, entryTable(node, listed, ctx));
        else list.replaceChildren(...top, ...groupBySet(listed).map(({ entry, alternates }) => entryCard(node, entry, ctx, alternates)));
    };
    search.oninput = draw;

    const load = async () => {
        const run = (section._load = (section._load || 0) + 1);
        try {
            const [loaded, models] = await Promise.all([
                loadParameterSets(node.type, { boxes: (node.widgets || []).map(widget => widget.name) }),
                modelIndex().catch(() => null), // without it, model values show by their file names
            ]);
            if (run !== section._load || !section.isConnected) return;
            entries = loaded;
            ctx.models = models;
            draw();
            // The pictures made with the sets' values come after: one pass over the recent outputs.
            const pictures = await loadSetPictures(loaded);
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

    const save = async () => {
        const name = await anomalousPrompt(t('currentNodeSaveName'), node.title || node.type, t('currentNodeSave'));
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
    tools.append(views, button('anomalous-node-section-btn', t('currentNodeSave'), save));
    head.append(el('h3', '', t('currentNodeParams')), tools);
    views.hidden = true;
    filter.hidden = true;
    load();
}
