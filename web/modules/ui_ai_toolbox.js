/**
 * "给 AI 的素材": the one picker for what the user hands the AI in a task (api/ai_toolbox.py), opened by the message
 * box's "+" (ui_ai_plus.js), the start's 「我的模型和工作流」 (ui_copilot_home_things.js) or the privacy overview. A large
 * window: a search over everything, the kinds (models, ways, combos, workflows, prompts, node types), the filters
 * all / given / favourites / recent; under them a column to narrow by source, type or job with the base model chips
 * (ui_ai_toolbox_sources.js), the cards (ui_ai_toolbox_cards.js) drawn as they scroll, and on the right what goes
 * along this time (ui_ai_toolbox_picked.js). A press on a card takes the thing along (a chip on the message,
 * ui_ai_mention.js; sent, it is on the task's picks) or puts it back; 详情 on a card shows it in full in the right
 * column instead (ui_ai_toolbox_detail.js). That column's foot: what the task has, how strictly the AI keeps to it,
 * and Done, which asks about ticked paragraphs of a model not taken along (ui_ai_model_lock.js). A task not made yet
 * (no id) has only Done. The picker keeps neither the picks nor the task: it asks the message box's `refs` handle
 * and the task as the page has it. What it showed last and what was sent lately: ai_toolbox_state.js.
 */

import { resolveLocale, translate as t } from './locales.js';
import { anomalousAlert } from './ui_dialog.js';
import { aiWindow } from './ui_ai_connect.js';
import { KINDS, PICK_KINDS, keptCatalog, loadPickerSources, searchItems } from './ai_toolbox_data.js';
import {
    countRecent, emptyPicks, filterPickerItems, keyOf, pickOffered,
    readPickerState, readRecent, rememberBase, rememberFacet, rememberKind,
    resolveOpenKind, standingInWithFavorites, taskEffectivePicks, totalPicks,
} from './ai_toolbox_state.js';
import { card, refreshCard, tbButton as button } from './ui_ai_toolbox_cards.js';
import { detail } from './ui_ai_toolbox_detail.js';
import { pickedList } from './ui_ai_toolbox_picked.js';
import { facetOf, facets, packItems, pageNodes, renderBases, renderFacets, renderFilterTabs, renderKindRail, renderModes, renderPackBar, renderSubhead } from './ui_ai_toolbox_sources.js';
import { icon } from './ui_ai_icons.js';
import { baseFamily, countBases } from './model_bases.js';
import { groupByPage, pageId, versionId } from './model_versions.js';
import { chosenVersion } from './ui_model_versions.js';
import { taskTitle } from './ai_task_title.js';
import { createViewScope } from './ui_lifecycle.js';
import { openListedModel } from './ui_scan_lists.js';
import { remindUnpicked } from './ui_ai_model_lock.js';
import { el } from './ui_dom.js';

const CHUNK = 60;
const SEARCH_DELAY_MS = 120;
let openNow = null; // {task, body, close, switchKind, updateTask}

async function postJson(url, body) {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return data;
}

const empty = () => emptyPicks(PICK_KINDS);
const total = box => totalPicks(box, PICK_KINDS);

/**
 * Opens or switches the single picker for `task`; `changed()` runs after a task pick update.
 * `options`: `{ kind: 'models' | 'ways' | 'other' | null, messageBox, focus, onClose, owner, messageBoxOf }`.
 */
export async function openToolbox(task, changed = () => {}, options = {}) {
    if (openNow?.body.isConnected) {
        const same = openNow.task === task.id;
        if (same && options.kind) {
            openNow.switchKind(resolveOpenKind(options.kind), task, options.messageBox);
            return;
        }
        openNow.close();
        openNow = null;
        if (same && !options.kind) return;
    }

    const scope = createViewScope();
    let currentTask = task;
    let messageBox = options.messageBox || null;
    const initialKind = resolveOpenKind(options.kind || null);
    if (options.kind) rememberKind(initialKind);
    const remembered = readPickerState();
    const state = {
        kind: initialKind, query: '', filter: 'all', focus: null, // focus: the thing shown in full
        facet: remembered.facets[initialKind] ?? null,
        base: initialKind === 'models' ? remembered.base : null,
        versions: new Map(), favorites: empty(), nodes: pageNodes(), catalog: keptCatalog(), ways: null,
        error: '', waysError: '', notice: '', saving: false, ticked: new Map(), // ticked: models whose paragraphs were ticked here
    };

    const byKey = new Map();
    const index = () => {
        byKey.clear();
        for (const item of [...state.nodes, ...packItems(state.nodes), ...(state.catalog || []), ...(state.ways || [])]) {
            byKey.set(keyOf(item.kind, item.id), item);
        }
    };
    index();
    if (options.focus) state.focus = byKey.get(keyOf('models', options.focus)) || null; // back from that model's page

    const msg = () => messageBox?.refs || null;
    const picked = item => Boolean(msg()?.has(item.kind, item.id));
    const inPack = item => item.kind === 'nodes' && Boolean(msg()?.has('packs', item.source?.key));
    const liked = item => state.favorites[item.kind]?.includes(item.id) || false;
    const made = () => Boolean(currentTask?.id);
    const standingIn = () => made() && standingInWithFavorites(currentTask, state.favorites, PICK_KINDS);
    const taskEffective = () => (made() ? taskEffectivePicks(currentTask, state.favorites, PICK_KINDS) : null);
    const given = item => Boolean(taskEffective()?.[item.kind]?.includes(item.id));
    const givenCount = () => total(taskEffective());
    const kindLoaded = kind => (kind === 'nodes' || kind === 'packs' ? true : kind === 'ways' ? state.ways !== null : state.catalog !== null);
    const favIdsFor = kind => (kind === 'nodes' ? [...(state.favorites.nodes || []), ...(state.favorites.packs || [])] : (state.favorites[kind] || []));

    const body = el('div', 'anomalous-tb');
    const forTask = el('div', 'anomalous-tb-for', t('aiTbFor', { task: taskTitle(currentTask) }));
    const top = el('div', 'anomalous-tb-top');
    const searchBox = el('label', 'anomalous-tb-search');
    const search = el('input');
    search.type = 'search';
    search.placeholder = t('aiTbSearch');
    searchBox.append(icon('search', 18), search, el('kbd', 'anomalous-tb-kbd', '/'));
    const filters = el('div', 'anomalous-tb-filters');
    const rail = el('nav', 'anomalous-tb-rail');
    top.append(rail, filters);
    const side = el('aside', 'anomalous-tb-facets');
    const gridWrap = el('div', 'anomalous-tb-grid-wrap');
    const subhead = el('div', 'anomalous-tb-subhead');
    const gridHead = el('div', 'anomalous-tb-grid-head');
    const baseBar = el('div', 'anomalous-model-bases anomalous-tb-bases');
    subhead.append(gridHead, baseBar);
    const scroller = el('div', 'anomalous-tb-scroller');
    const grid = el('div', 'anomalous-tb-grid');
    const sentinel = el('div', 'anomalous-tb-sentinel');
    scroller.append(grid, sentinel);
    const packBar = el('div', 'anomalous-tb-pack');
    gridWrap.append(subhead, packBar, scroller);
    const pane = el('aside', 'anomalous-tb-pane');
    const paneHead = el('div', 'anomalous-tb-pane-head');
    const paneBody = el('div', 'anomalous-tb-pane-body');
    const paneFoot = el('div', 'anomalous-tb-pane-foot');
    pane.append(paneHead, paneBody, paneFoot);
    const main = el('div', 'anomalous-tb-main');
    main.append(side, gridWrap, pane);
    body.append(top, main);

    let closeFrame = () => {};
    let observer = null;
    let timer = null;
    scope.onDispose(() => {
        observer?.disconnect();
        clearTimeout(timer);
    });

    /** The large window, with the task and the search in its title bar. */
    function place() {
        closeFrame = aiWindow(t('aiToolboxTitle'), body, () => options.onClose?.()); // opened from elsewhere: back there
        const dialog = body.closest('.anomalous-ai-connect-dialog');
        dialog?.classList.add('is-toolbox');
        dialog?.querySelector('.anomalous-ai-connect-close')?.before(forTask, searchBox);
    }

    const close = () => {
        scope.dispose();
        body.remove();
        closeFrame();
        if (openNow?.body === body) openNow = null;
    };

    const cards = new Map();
    const ctx = {
        picked, inPack, favorite: liked, given,
        get showTakeBack() { return state.filter === 'given'; },
        privateTask: () => Boolean(currentTask?.private),
        task: () => currentTask,
        setNote: (ref, text) => msg()?.setNote?.(ref.kind, ref.id, text),
        itemOf: ref => ref.item || byKey.get(keyOf(ref.kind, ref.id)),
        openDetail: item => showDetail(item),
        isFocus: item => state.focus?.kind === item.kind && state.focus?.id === item.id,
        ticked: item => state.ticked.set(item.id, item),
        toggle: item => toggleItem(item),
        star: item => setFavorite(item),
        promptPicked: id => Boolean(msg()?.has('prompts', id)),
        pickPrompt: id => togglePrompt(id),
        takeBack: item => removeTaskItem(item),
        removePicked: ref => msg()?.remove?.(ref.kind, ref.id),
        showVersion,
        openModel: options.owner ? item => openModelPage(item) : null,
    };

    /** The model's own page in the browser (details, pictures, versions); its Back reopens the picker on it. */
    function openModelPage(item) {
        const [, type, pathIdx, rel] = /^([\w-]+):(\d+):(.+)$/.exec(String(item.id)) || [];
        if (!rel) return;
        const again = { ...options, kind: state.kind, focus: item.id };
        close();
        void openListedModel(options.owner, { type, path_idx: Number(pathIdx), rel, filename: item.file },
            () => { options.owner.goTo('ai'); void openToolbox(currentTask, changed, { ...again, messageBox: options.messageBoxOf?.() || messageBox }); });
    }

    function refreshAllCards() {
        for (const [key, node] of cards) {
            const item = byKey.get(key);
            if (item) refreshCard(node, item, ctx);
        }
    }

    function toggleItem(item) {
        const handle = msg();
        if (!handle) return;
        state.notice = '';
        if (handle.has(item.kind, item.id)) handle.remove(item.kind, item.id);
        else if (!handle.add(item)) {
            state.notice = t('aiTbMessageFull', { max: handle.count() + handle.room() });
            drawFoot();
        }
    }

    /** `item` in full in the right column; null: back to what is taken along. */
    function showDetail(item) {
        state.focus = item;
        for (const [key, node] of cards) node.classList.toggle('is-focus', Boolean(item) && key === keyOf(item.kind, item.id));
        drawPane();
        drawFoot();
        paneBody.scrollTop = 0;
    }

    function togglePrompt(id) {
        const item = byKey.get(keyOf('prompts', id));
        if (item) toggleItem(item);
    }

    function showVersion(item, version) {
        state.versions.set(pageId(item), versionId(version));
        version.versions = item.versions;
        const old = cards.get(keyOf('models', item.id));
        const drawn = card(version, ctx);
        old?.replaceWith(drawn);
        cards.delete(keyOf('models', item.id));
        cards.set(keyOf('models', version.id), drawn);
        if (picked(item)) msg()?.swap('models', item.id, version);
        if (state.focus === item) showDetail(version);
    }

    async function saveTaskToolbox(next) {
        if (state.saving) return;
        state.saving = true;
        state.notice = '';
        drawFoot();
        try {
            await postJson(`/anomalous/ai_tasks/${encodeURIComponent(currentTask.id)}/toolbox`, next);
            currentTask = { ...currentTask, toolbox: next };
            drawFilters();
            refreshAllCards();
            if (state.filter === 'given') drawGrid();
            drawPane();
            changed();
        } catch (error) {
            await anomalousAlert(error.message);
        } finally {
            state.saving = false;
            drawFoot();
        }
    }

    async function removeTaskItem(item) {
        const box = taskEffective();
        if (!box) return;
        const next = { mode: box.mode || 'prefer', ...empty() };
        for (const kind of PICK_KINDS) {
            next[kind] = (box[kind] || []).filter(id => !(kind === item.kind && id === item.id));
        }
        await saveTaskToolbox(next);
    }

    async function setMode(mode) {
        const box = taskEffective();
        if (!total(box) || (box.mode || 'prefer') === mode) return;
        const next = { mode, ...empty() };
        for (const kind of PICK_KINDS) next[kind] = [...(box[kind] || [])];
        await saveTaskToolbox(next);
    }

    async function setFavorite(item) {
        const next = { ...state.favorites, [item.kind]: liked(item) ? state.favorites[item.kind].filter(id => id !== item.id) : [...state.favorites[item.kind], item.id] };
        try {
            state.favorites = { ...empty(), ...(await postJson('/anomalous/ai_toolbox/favorites', next)).favorites };
        } catch (error) {
            await anomalousAlert(error.message);
            return;
        }
        refreshAllCards();
        drawFilters();
        if (state.filter === 'liked' || (state.filter === 'given' && standingIn())) drawGrid(); // elsewhere it stays put: no jump to the top
        drawPane();
        drawFoot();
    }

    const rawItemsOf = (kind, includePacks = false) => {
        if (kind === 'nodes') return includePacks ? [...state.nodes, ...packItems(state.nodes)] : state.nodes;
        if (kind === 'ways') return state.ways || [];
        return (state.catalog || []).filter(item => item.kind === kind);
    };

    const recentCount = () => countRecent(readRecent(), byKey, kindLoaded);

    /** The things of `kind` the search and the filter list, before the second column narrows them. */
    const listed = kind => filterPickerItems({
        kind, filter: state.filter, query: state.query, rawItems: rawItemsOf(kind, state.filter !== 'all'),
        recentEntries: readRecent(), byKey, favIds: favIdsFor(kind), given, liked, search: searchItems,
    });

    /** The cards of the kind shown, and what the second column and the base chips are on: the user's choice, or
     * everything where this list does not offer it (the choice itself stays for the lists that do). */
    function shown() {
        let items = listed(state.kind);
        const beforeFacet = items;
        const facet = pickOffered(state.facet, facets(beforeFacet, state.kind).map(each => each.key));
        if (facet) items = items.filter(item => facetOf(item)?.key === facet);
        if (state.kind !== 'models') return { items, matchedFiles: items.length, beforeFacet, beforeBase: [], facet, base: null };
        const beforeBase = items;
        const base = pickOffered(state.base, countBases(items).map(([family]) => family));
        if (base !== null) items = items.filter(item => baseFamily(item) === base);
        const matchedFiles = items.length;
        // The versions of a model on one card, as the Models page has them: the one on the message, else the one last shown here or pinned there.
        const pickedVersions = new Map((msg()?.itemsOf('models') || []).map(ref => byKey.get(keyOf('models', ref.id))).filter(Boolean).map(item => [pageId(item), versionId(item)]));
        const folded = groupByPage(items, page => pickedVersions.get(page) || state.versions.get(page) || chosenVersion(page));
        return { items: folded.map(({ model, versions }) => Object.assign(model, { versions })), matchedFiles, beforeFacet, beforeBase, facet, base };
    }

    function drawRail() {
        const showMatches = Boolean(state.query || state.filter !== 'all');
        renderKindRail({
            rail, kinds: KINDS, activeKind: state.kind,
            countOf: kind => msg()?.countOf(kind) || 0,
            matchCountOf: kind => (showMatches ? listed(kind).length : null),
            onSwitch: switchTo,
        });
    }

    function drawFilters() {
        renderFilterTabs({
            filters, activeFilter: state.filter,
            counts: { given: made() ? givenCount() : null, liked: total(state.favorites), recent: recentCount() },
            onPick: (key) => { state.filter = key; drawAll(); },
        });
    }

    let facetOn = null; // the second column's choice the grid shows now (shown)
    function drawPackBar() {
        const pack = state.kind === 'nodes' && facetOn ? byKey.get(keyOf('packs', facetOn)) : null;
        renderPackBar({ packBar, pack, on: Boolean(pack && msg()?.has('packs', pack.id)), onToggle: () => pack && toggleItem(pack) });
    }

    function drawGrid() {
        observer?.disconnect();
        cards.clear();
        const { items, matchedFiles, beforeFacet, beforeBase, facet, base } = shown();
        facetOn = facet;
        renderFacets({
            side, kind: state.kind, activeFacet: facet, beforeFacet,
            hasPack: key => Boolean(msg()?.has('packs', key)),
            onPick: (key) => { state.facet = key; rememberFacet(state.kind, key); drawGrid(); },
        });
        renderBases({ baseBar, models: beforeBase, active: base, onPick: (family) => { state.base = family; rememberBase(family); drawGrid(); } });
        const facetLabel = facet ? (facets(beforeFacet, state.kind).find(each => each.key === facet)?.label || facet) : '';
        const countText = state.kind === 'models' && matchedFiles > items.length
            ? t('aiTbCountFolded', { cards: items.length, files: matchedFiles }) : t('aiTbCount', { count: items.length });
        renderSubhead({ gridHead, baseBar, kind: state.kind, facetLabel, countText });
        grid.dataset.kind = state.kind;
        drawPackBar();
        const loadError = state.kind === 'ways' ? state.waysError : state.kind !== 'nodes' ? state.error : '';
        if (!kindLoaded(state.kind)) {
            if (loadError) grid.replaceChildren(el('div', 'anomalous-tb-note is-error', loadError));
            else grid.replaceChildren(...Array.from({ length: 8 }, () => el('div', 'anomalous-tb-card is-skeleton')));
            return;
        }
        if (!items.length) {
            const emptyKey = state.query ? 'aiToolboxEmptyList' : state.filter === 'given' ? 'aiTbEmptyGiven' : state.filter === 'recent' ? 'aiTbEmptyRecent' : state.filter === 'liked' ? 'aiToolboxNone' : 'aiToolboxEmptyList';
            grid.replaceChildren(el('div', 'anomalous-tb-note', t(emptyKey)));
            return;
        }
        grid.replaceChildren();
        let drawn = 0;
        const more = () => {
            const next = items.slice(drawn, drawn + CHUNK);
            drawn += next.length;
            grid.append(...next.map((item) => {
                const node = card(item, ctx);
                cards.set(keyOf(item.kind, item.id), node);
                return node;
            }));
            if (drawn >= items.length) observer?.disconnect();
        };
        more();
        observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) more(); }, { root: scroller, rootMargin: '400px' });
        observer.observe(sentinel);
        scroller.scrollTop = 0;
    }

    function drawPane() {
        const refs = msg()?.items?.() || [];
        const count = el('span', 'anomalous-tb-count', String(refs.length));
        count.hidden = !refs.length;
        if (state.focus) {
            paneHead.replaceChildren(button('anomalous-tb-back', [icon('chevronLeft', 15), t('aiTbTaken'), count], () => showDetail(null)));
            paneBody.replaceChildren(detail(state.focus, ctx));
        } else {
            paneHead.replaceChildren(el('h3', 'anomalous-tb-pane-title', t('aiTbTaken')), count);
            paneBody.replaceChildren(...pickedList(refs, ctx));
        }
    }

    /** What the task has, listed: in the kind shown when it has some of it, else in the first kind that does. */
    function showGiven() {
        state.filter = 'given';
        const kind = KINDS.find(each => rawItemsOf(each, true).some(given));
        if (kind && !rawItemsOf(state.kind, true).some(given)) switchTo(kind);
        else drawAll();
    }

    function drawFoot() {
        const nodes = [];
        const count = made() ? givenCount() : 0;
        if (state.notice) nodes.push(el('div', 'anomalous-tb-full-note', state.notice));
        if (count && !state.focus) {
            nodes.push(button('anomalous-tb-status-btn', currentTask.toolbox ? t('aiTbTaskHas', { count }) : t('aiTbFavStandIn', { count }), showGiven),
                renderModes({ active: taskEffective()?.mode || 'prefer', disabled: state.saving, onPick: mode => void setMode(mode) }));
        }
        nodes.push(button('anomalous-tb-done', t('aiTbDone'), async () => { if (await remindUnpicked(state.ticked, picked, item => toggleItem(item))) close(); }));
        paneFoot.replaceChildren(...nodes);
    }

    function drawAll() {
        drawRail();
        drawFilters();
        drawGrid();
        drawPane();
        drawFoot();
    }

    function switchTo(kind, nextTask = currentTask, nextBox = messageBox) {
        currentTask = nextTask;
        attachMessageBox(nextBox);
        rememberKind(kind);
        const mem = readPickerState();
        state.kind = kind;
        state.facet = mem.facets[kind] ?? null;
        state.base = kind === 'models' ? mem.base : null;
        state.focus = null;
        state.notice = '';
        drawAll();
        search.focus();
    }

    let boxAbort = null;
    scope.onDispose(() => boxAbort?.abort());
    function attachMessageBox(nextBox) {
        if (nextBox === messageBox && boxAbort) return;
        boxAbort?.abort();
        boxAbort = null;
        messageBox = nextBox || null;
        if (!messageBox) return;
        boxAbort = new AbortController();
        messageBox.addEventListener('anomalous-refs', () => {
            if (msg()?.room() > 0) state.notice = '';
            refreshAllCards();
            drawRail();
            drawPackBar();
            drawFoot();
            drawPane();
        }, { signal: boxAbort.signal });
    }
    attachMessageBox(messageBox);

    let lastTaskSnap = '';
    function updateTask(nextTask) {
        if (!nextTask) return;
        const snap = JSON.stringify([nextTask.toolbox || null, nextTask.title || '', Boolean(nextTask.ended)]);
        currentTask = nextTask;
        if (snap === lastTaskSnap) return;
        lastTaskSnap = snap;
        forTask.textContent = t('aiTbFor', { task: taskTitle(currentTask) });
        refreshAllCards();
        drawFilters();
        if (state.filter === 'given') drawGrid();
        drawPane();
        drawFoot();
    }

    search.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            state.query = search.value.trim();
            state.facet = null;
            drawRail();
            drawGrid();
        }, SEARCH_DELAY_MS);
    });
    body.addEventListener('keydown', (event) => {
        if (event.key === '/' && event.target !== search) {
            event.preventDefault();
            search.focus();
        }
    });

    place();
    openNow = { task: task.id, body, close, switchKind: switchTo, updateTask };
    drawAll();
    search.focus();

    loadPickerSources({
        locale: resolveLocale(), signal: scope.signal, freshCatalog: Boolean(state.catalog),
        onFavorites: (favorites) => {
            state.favorites = { ...empty(), ...favorites };
            refreshAllCards();
            drawFilters();
            if (state.filter === 'liked' || (state.filter === 'given' && standingIn()) || (state.filter === 'all' && !state.query)) drawGrid();
            drawPane();
            drawFoot();
        },
        onWays: (items, error) => {
            if (items) { state.ways = items; index(); drawRail(); drawFilters(); } else state.waysError = error;
            if (state.kind === 'ways') drawGrid();
        },
        onCatalog: (items, error) => {
            if (items) { state.catalog = items; index(); drawRail(); drawFilters(); } else state.error = error;
            if (state.kind !== 'nodes' && state.kind !== 'ways' && (items || !state.catalog)) drawGrid();
            if (options.focus && !state.focus && byKey.has(keyOf('models', options.focus))) showDetail(byKey.get(keyOf('models', options.focus)));
        },
    });
}
