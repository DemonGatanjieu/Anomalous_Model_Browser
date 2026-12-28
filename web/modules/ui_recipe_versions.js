/**
 * The 版本 page of a workflow's details, beside the pictures of the version chosen (ui_recipe_side.js): the
 * workflow as it is now, then each kept version, newest first, a card with the newest picture made with its
 * values, when it came to be and what was changed then, in words (recipe_versions.js). A press on one shows
 * the page by it: its pictures, what putting it back would change and the button that does; the bar's Open
 * opens it on a new canvas. Every version is read whole once, when the page first shows (ctx.versions, let go with the details). Putting one
 * back keeps the present state first (and puts back the presets a model fix changed, server side), then
 * `ctx.onRestored(result)` draws the details again. Over them, whether ComfyUI has the workflow too (ui_comfy_twin.js).
 */

import { translate as t } from './locales.js';
import { anomalousAlert, anomalousConfirm } from './ui_dialog.js';
import { appendText, button, dateText } from './ui_recipe_detail_dom.js';
import { appendChanges, filesOf, lookUpPictures, signatureOf } from './ui_preset_cards.js';
import { renderTwins } from './ui_comfy_twin.js';
import { outputThumbnailUrl } from './ui_recipe_gallery.js';
import { wholeParams } from './ui_param_set_keys.js';
import { backNotes, versionChanges, versionStates } from './recipe_versions.js';
import { shortName } from './recipe_flow.js';
import { paramLabel } from './reading_view.js';
import { readFlow } from './recipe_flow.js';
import { whenKey } from './script_drafts.js';

const AT_ONCE = 4; // versions read at a time

/** A moment as one says it: "昨天 14:20"; an older one with its date and the time. */
export function whenText(time) {
    const { key, values } = whenKey(Number(time) || 0);
    const clock = key.startsWith('draftsDate') ? ` ${new Date(Number(time)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '';
    return `${t(key, values)}${clock}`;
}

/** What was changed from card `before` to card `after`, in words' order. */
function changesOf(ctx, before, after, cause) {
    const flow = readFlow(after.workflow);
    return versionChanges(wholeParams(before.workflow), wholeParams(after.workflow), (node, widget) => paramLabel(flow, node.id, widget), cause, filesOf(ctx, before, after));
}

/** Reads every kept version once, a few at a time, and draws the page again. */
async function readVersions(ctx) {
    const read = ctx.versions = { ready: false, data: new Map() };
    const waiting = ctx.history.map(entry => entry.version);
    const worker = async () => {
        for (let version = waiting.shift(); version; version = waiting.shift()) {
            const url = `/anomalous/recipe_version?filename=${encodeURIComponent(ctx.owner.recipeDetailFilename)}&version=${encodeURIComponent(version)}`;
            const data = await fetch(url).then(response => (response.ok ? response.json() : null)).then(payload => payload?.data, () => null);
            read.data.set(version, data?.workflow ? data : null);
        }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    read.ready = true;
    ctx.rerender();
    if (!ctx.modelIndex) void ctx.indexRead.then(ctx.rerender); // one model under two names is told by it
}

async function restore(ctx, state) {
    const presets = state.reason?.presets ? t('versionRestorePresets', { count: state.reason.presets }) : '';
    if (!await anomalousConfirm(t('versionRestoreConfirm', { name: whenText(state.time) }) + presets, t('versionRestore'), { okLabel: t('versionRestore'), okClass: 'anomalous-btn-primary' })) return;
    try {
        const response = await fetch('/anomalous/restore_recipe_version', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: ctx.owner.recipeDetailFilename, version: state.version }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.status !== 'success') throw new Error(result.message || 'restore failed');
        await ctx.owner.refreshRecipes();
        ctx.onRestored(result);
    } catch (error) {
        console.error('Could not restore recipe version:', error);
        await anomalousAlert(t('recipeUpdateError'));
    }
}

/** A quiet bar over the versions while some repeat the one before (asked once); "合并" sends the repeats to the
 * Recycle Bin and the details are drawn again (onRestored({ tidied })). */
async function repeatsBar(section, ctx) {
    const filename = ctx.owner.recipeDetailFilename;
    ctx.versions.repeats ||= fetch(`/anomalous/recipe_history?filename=${encodeURIComponent(filename)}`, { cache: 'no-store' })
        .then(response => response.json()).then(answer => (answer?.status === 'success' && answer.repeats) || 0, () => 0);
    const count = await ctx.versions.repeats;
    if (!count || !section.isConnected || ctx.owner.recipeDetailFilename !== filename) return;
    const bar = document.createElement('div');
    bar.className = 'anomalous-ver-tidy';
    bar.setAttribute('role', 'status');
    section.querySelector('.anomalous-ver-list').before(bar);
    appendText(bar, 'span', t('versionRepeats', { count }));
    const merge = button(bar, t('versionTidy'), 'anomalous-ver-button');
    merge.onclick = async () => {
        merge.disabled = true;
        try {
            const response = await fetch('/anomalous/recipe_history_tidy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filename }) });
            const result = await response.json().catch(() => ({}));
            if (!response.ok || result.status !== 'success') throw new Error(result.message || `HTTP ${response.status}`);
            ctx.onRestored({ tidied: result.removed || 0 });
        } catch (error) {
            console.error('Could not merge the repeated versions:', error);
            await anomalousAlert(t('versionTidyFailed', { message: error.message }));
            merge.disabled = false;
        }
    };
}

/** What the change that made `state` changed. */
function madeBy(parent, ctx, state) {
    const { before, data } = state;
    const say = key => appendText(parent, 'p', t(key), 'anomalous-ver-words');
    if (!before) return say(!state.version ? 'versionNone' : state.reason?.kind === 'model_fix' ? 'versionBeforeFix' : 'versionFirst');
    if (!ctx.versions.ready) return say('versionReading');
    if (!data) return say('versionUnreadable');
    if (!before.data) return say('versionBeforeUnreadable');
    const changes = changesOf(ctx, before.data, data, state.cause);
    if (changes.length) return appendChanges(appendText(parent, 'div', '', 'anomalous-wfd-changes'), changes);
    return say(signatureOf(before.data) === signatureOf(data) ? 'versionSame' : 'versionUnread');
}

/** Whether no version made a picture: the workflow has none at all, or every state was looked up in vain. The page then does without them. */
export function withoutPictures(ctx) {
    const signatures = [ctx.recipe, ...(ctx.versions?.data.values() || [])].map(signatureOf).filter(Boolean);
    if (signatures.some(signature => ctx.pictures?.found[signature]?.newest)) return false;
    if (ctx.gallery.status === 'ready' && !ctx.gallery.images.length) return true;
    return Boolean(ctx.versions?.ready && ctx.pictures && !ctx.pictures.waiting) && signatures.every(signature => ctx.pictures.asked.has(signature));
}

/** Under the chosen version: what putting it back changes now, what it would then lack, and the button; no button where all it would bring back is a file that is gone. */
function putBack(parent, ctx, state) {
    const box = appendText(parent, 'div', '', 'anomalous-ver-back');
    const changes = changesOf(ctx, ctx.recipe, state.data);
    const { onlyPlace, moved, missing } = backNotes(changes, ctx.modelsOf(state.data), ctx.references);
    if (onlyPlace && moved.length) return void appendText(box, 'p', t('versionBackPlaceGone'), 'anomalous-ver-words');
    appendText(box, 'p', t(onlyPlace ? 'versionBackPlace' : changes.length ? 'versionBackChanges' : 'versionBackSame'), 'anomalous-ver-words');
    if (changes.length && !onlyPlace) appendChanges(appendText(box, 'div', '', 'anomalous-wfd-changes'), changes);
    const warn = (key, files) => {
        const names = files.map(shortName).join(t('listSeparator'));
        appendText(box, 'p', t(key, { count: files.length, names }), 'anomalous-ver-words is-warning').title = files.join('\n');
    };
    if (moved.length) warn('versionBackMoved', moved);
    if (missing.length) warn('versionBackLacks', missing);
    button(box, `↶ ${t('versionRestore')}`, 'anomalous-ver-button is-main').onclick = () => restore(ctx, state);
}

const CAUSES = { model_fix: 'versionCauseFix', restore: 'versionCauseRestore' };

/** `picture`: the newest made with its values; `bare`: the page does without pictures. */
function versionCard(list, ctx, state, picture, bare) {
    const chosen = ctx.view.version === state.version;
    const card = appendText(list, 'li', '', `anomalous-ver-card${chosen ? ' is-active' : ''}`);
    const cover = bare ? null : appendText(card, 'span', '', 'anomalous-ver-cover');
    if (picture) {
        const image = document.createElement('img');
        image.src = outputThumbnailUrl(picture);
        image.alt = '';
        image.loading = 'lazy';
        cover.append(image);
    } else if (cover && ctx.versions.ready) cover.textContent = t('versionNoCover');
    const body = appendText(card, 'div', '', 'anomalous-ver-body');
    const head = appendText(body, 'div', '', 'anomalous-ver-head');
    const pick = button(head, state.version ? t('versionOld', { time: whenText(state.time) }) : t('versionNow'), 'anomalous-ver-pick'); // lies over the whole card
    pick.title = dateText(state.time);
    pick.setAttribute('aria-pressed', String(chosen));
    pick.disabled = Boolean(state.version) && !state.data;
    pick.onclick = () => {
        ctx.showVersion(state.version);
        ctx.owner.recipeDetailView?.querySelector('.anomalous-ver-card.is-active')?.scrollIntoView({ block: 'nearest' }); // its button too
    };
    if (!state.version) appendText(head, 'span', whenText(state.time), 'anomalous-ver-note');
    if (CAUSES[state.cause?.kind]) appendText(head, 'span', t(CAUSES[state.cause.kind]), 'anomalous-ver-note');
    madeBy(body, ctx, state);
    if (chosen && state.version) putBack(body, ctx, state);
}

/** The version shown on the page as { name, data }, or null for the workflow now. */
export function shownVersion(ctx) {
    const state = ctx.view.version && versionStates(ctx.recipe, ctx.history, ctx.versions?.data).find(item => item.version === ctx.view.version);
    return state?.data ? { name: t('versionOld', { time: whenText(state.time) }), data: state.data } : null;
}

/** Draws the versions of the shown workflow into `content`. */
export function renderVersions(content, ctx) {
    if (!ctx.versions) void readVersions(ctx);
    const section = appendText(content, 'section', '', 'anomalous-ver');
    const states = versionStates(ctx.recipe, ctx.history, ctx.versions.data);
    const bare = withoutPictures(ctx);
    if (states.length > 1) appendText(section, 'p', t(bare ? 'versionLeadBare' : 'versionLead'), 'anomalous-ver-words');
    renderTwins(section, ctx, data => changesOf(ctx, ctx.recipe, data));
    const found = ctx.versions.ready ? lookUpPictures(ctx, states.map(state => state.data)) : {};
    const list = appendText(section, 'ol', '', 'anomalous-ver-list');
    for (const state of states) versionCard(list, ctx, state, found[signatureOf(state.data)]?.newest, bare);
    if (states.length > 2) void repeatsBar(section, ctx);
}
