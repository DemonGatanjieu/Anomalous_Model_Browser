/**
 * One ComfyUI template's details, in place of the template list (ui_official_templates.js): its picture,
 * name, full description, tags and model families, then whether it runs here. Missing nodes are listed, each
 * a way into ComfyUI-Manager (ui_pack_usage.js openManager, the name searched and copied); missing models are
 * listed with their folder, and "Download missing" asks Model Check's sources (POST /anomalous/download/lookup)
 * and opens its download dialog (ui_model_download.js: the source, the folder to choose, the confirmation).
 * "Open on canvas" opens it in a tab of its own, "Open anyway" when something is missing (a model can be swapped
 * for one of the user's). "Check again" reads it anew, and so does a download of one of its models finishing.
 */

import { resolveLocale, translate as t } from './locales.js';
import { findManager, openManager } from './ui_pack_usage.js';
import { openDownloadDialog } from './ui_model_download.js';
import { watchDownloads } from './model_download.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { lookupTemplateModels, openTemplate, templateDetail } from './official_templates.js';
import { statusBadge, templateThumb } from './ui_official_templates.js';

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

function section(title, ...children) {
    const box = el('section', 'anomalous-tpl-section');
    box.append(el('h4', 'anomalous-tpl-section-title', title), ...children);
    return box;
}

/**
 * Draws the details of list entry `item` into `holder`. `owner`: AMB's window; `scope`: the window's;
 * `closeAll()` closes the window and AMB's; `onBack()` goes back to the list.
 */
export function showTemplateDetail(holder, { owner, item, scope, closeAll, onBack }) {
    let detail = null;
    let controller = null;
    let stopWatching = () => {};
    const note = el('p', 'anomalous-tpl-note');
    note.setAttribute('role', 'status');
    const say = (text, tone = '') => {
        note.textContent = text || '';
        note.className = `anomalous-tpl-note${tone ? ` is-${tone}` : ''}`;
        if (text && note.isConnected) note.scrollIntoView({ block: 'nearest' });
    };
    const back = button('anomalous-tpl-back', `← ${t('tplBack')}`, () => {
        leave();
        onBack();
    });
    const body = el('div', 'anomalous-tpl-detail');
    holder.replaceChildren(back, body);
    const leave = () => {
        controller?.abort();
        stopWatching();
    };
    scope.onDispose(leave);

    function head() {
        const top = el('div', 'anomalous-tpl-detail-head');
        const text = el('div', 'anomalous-tpl-detail-words');
        text.append(el('h3', 'anomalous-tpl-detail-title', words(detail.title) || detail.display_title || detail.name), statusBadge(detail.status));
        const about = words(detail.description);
        if (about) text.append(el('p', 'anomalous-tpl-detail-desc', about));
        const tags = words(detail.tags);
        if (Array.isArray(tags) && tags.length) text.append(el('p', 'anomalous-tpl-detail-tags', tags.join(' · ')));
        const families = (detail.models || []).filter(name => name && !/^none$/i.test(name));
        if (families.length) text.append(el('p', 'anomalous-tpl-detail-tags', t('tplModelFamilies', { names: families.join(' · ') })));
        top.append(templateThumb(detail, 'anomalous-tpl-detail-thumb'), text);
        return top;
    }

    function nodesPart() {
        const list = el('ul', 'anomalous-tpl-lacks');
        for (const type of detail.missing_nodes) {
            const row = el('li', 'anomalous-tpl-lack');
            const find = button('anomalous-tpl-lack-action', t('tplFindNode'), async () => {
                find.disabled = true;
                const manager = await findManager().catch(() => null);
                find.disabled = false;
                if (!manager) {
                    try {
                        await navigator.clipboard?.writeText(type);
                    } catch (_) { /* no clipboard here: the name is on the page */ }
                    say(t('tplNoManager', { name: type }), 'bad');
                    return;
                }
                void openManager({ close: () => closeAll(true) }, { name: type });
            });
            find.title = t('tplFindNodeHint');
            row.append(el('code', 'anomalous-tpl-lack-name', type), find);
            list.append(row);
        }
        return section(t('tplNodesMissing', { count: detail.missing_nodes.length }), el('p', 'anomalous-tpl-section-hint', t('tplNodesHint')), list);
    }

    function modelsPart() {
        const list = el('ul', 'anomalous-tpl-lacks');
        for (const model of detail.missing_models) {
            const row = el('li', 'anomalous-tpl-lack');
            row.append(el('code', 'anomalous-tpl-lack-name', model.filename), el('span', 'anomalous-tpl-lack-folder', t('tplModelFolder', { folder: model.directory })));
            list.append(row);
        }
        const get = button('anomalous-tpl-download', t('tplDownloadMissing'), () => void download(get));
        get.title = t('tplDownloadMissingHint');
        return section(t('tplModelsMissing', { count: detail.missing_models.length }), list, get);
    }

    async function download(get) {
        get.disabled = true;
        say(t('tplLookingUp'));
        try {
            const { items, unfound, settings } = await lookupTemplateModels(detail.missing_models);
            const missed = unfound.map(item => item.filename).join(', ');
            if (!items.length) {
                say(t('tplNoSource', { names: missed }), 'bad');
                return;
            }
            say(missed ? t('tplSomeNoSource', { names: missed }) : '');
            const started = await openDownloadDialog(owner, items, settings);
            if (started) say(t('tplDownloading'), 'ok');
        } catch (error) {
            say(t('tplLookupFailed', { error: error.message }), 'bad');
        } finally {
            get.disabled = false;
        }
    }

    function readyPart() {
        const key = detail.status === 'paid_api' ? 'tplPaidNote' : detail.status === 'ready' ? 'tplReadyNote' : '';
        return key ? el('p', `anomalous-tpl-state is-${detail.status}`, t(key)) : null;
    }

    function actions() {
        const lacking = detail.missing_nodes.length || detail.missing_models.length;
        const row = el('div', 'anomalous-tpl-actions');
        const open = button('anomalous-tpl-open', t(lacking ? 'tplOpenAnyway' : 'tplOpen'), async () => {
            open.disabled = true;
            try {
                await openTemplate(detail, words(detail.title) || detail.display_title);
                showWorkbenchToast(t('tplOpened', { name: words(detail.title) || detail.name }));
                closeAll(true);
            } catch (error) {
                open.disabled = false;
                say(t('tplOpenFailed', { error: error.message }), 'bad');
            }
        });
        const again = button('anomalous-tpl-again', t('tplCheckAgain'), () => void read());
        again.title = t('tplCheckAgainHint');
        row.append(open, again);
        if (lacking) row.append(el('span', 'anomalous-tpl-actions-note', t('tplOpenAnywayNote')));
        return row;
    }

    /** Reads the details again when a download of one of its missing models ends. */
    function watch() {
        stopWatching();
        const wanted = new Set(detail.missing_models.map(model => model.filename));
        if (!wanted.size) return;
        const finished = new Set();
        stopWatching = watchDownloads((jobs) => {
            for (const job of jobs.values()) {
                if (job.state !== 'done' || !wanted.has(job.value) || finished.has(job.id)) continue;
                finished.add(job.id);
                void read();
                return;
            }
        });
    }

    function draw() {
        const parts = [head(), readyPart()];
        if (detail.missing_nodes.length) parts.push(nodesPart());
        if (detail.missing_models.length) parts.push(modelsPart());
        parts.push(actions(), note);
        body.replaceChildren(...parts.filter(Boolean));
        watch();
    }

    async function read() {
        controller?.abort();
        controller = new AbortController();
        const mine = controller;
        if (!detail) body.replaceChildren(el('p', 'anomalous-tpl-count', t('tplLoading')));
        else say(t('tplChecking'));
        try {
            const data = await templateDetail(item.name, AbortSignal.any([mine.signal, scope.signal]));
            if (mine !== controller) return;
            detail = { ...data, missing_nodes: data.missing_nodes || [], missing_models: data.missing_models || [] };
            draw();
            if (note.textContent === t('tplChecking')) say('');
        } catch (error) {
            if (error.name === 'AbortError' || mine !== controller) return;
            if (detail) say(t('tplLoadFailed', { error: error.message }), 'bad');
            else body.replaceChildren(el('p', 'anomalous-tpl-count', t('tplLoadFailed', { error: error.message })));
        }
    }

    void read();
}
