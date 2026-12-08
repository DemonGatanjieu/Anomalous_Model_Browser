/**
 * A workflow's versions in its details (the 版本 view): a quiet timeline on the reading paper, the workflow as
 * it is now on top, then each kept version, newest first, by why it was kept (api/recipe_store.py `reason`:
 * the workflow or its default values updated, a missing model fixed "A → B" by AMB's names with how many
 * presets went along, the backup kept before a restore; an older version without one says only that it is an
 * earlier save) and when. Each opens a comparison with the workflow now (recipe_diff.js) or is restored; a
 * restore keeps the present state first (and puts back the presets a model fix changed, server side), then
 * `onRestored(result)` draws the details again.
 */

import { translate as t } from './locales.js';
import { anomalousAlert, anomalousConfirm } from './ui_dialog.js';
import { buildRecipeDiff, diffIsEmpty } from './recipe_diff.js';
import { paintModelName } from './ui_model_name_switch.js';
import { appendText, appendValueViewer, button, dateText } from './ui_recipe_detail_dom.js';

function fullDiffValue(value) {
    if (value === null || value === undefined || value === '') return t('recipeDetailUnavailable');
    if (typeof value === 'string') return value.trim();
    try { return JSON.stringify(value, null, 2); } catch (error) { return String(value); }
}

export function diffCategoryLabel(category) {
    return t({
        pinned: 'recipeDiffPinned',
        prompts: 'recipeDiffPrompts',
        models: 'recipeDiffModels',
        parameters: 'recipeDiffParameters',
        workflow: 'recipeDiffWorkflow',
        presentation: 'recipeDiffPresentation',
    }[category] || 'recipeDiffOther');
}

export function appendDiffValue(parent, label, value, kind) {
    const item = document.createElement('div');
    item.className = `anomalous-recipe-diff-value anomalous-recipe-diff-value-${kind}`;
    appendText(item, 'small', label, 'anomalous-recipe-detail-muted');
    appendValueViewer(item, fullDiffValue(value));
    parent.appendChild(item);
}

/** The comparison of `version` with the workflow now, under `parent`; `trigger` waits while it loads. */
export function renderDiffPanel(parent, owner, recipe, version, trigger) {
    const panel = document.createElement('div');
    panel.className = 'anomalous-recipe-version-diff';
    appendText(panel, 'strong', t('recipeDiffLoading'));
    parent.appendChild(panel);
    trigger.disabled = true;
    fetch(`/anomalous/recipe_version?filename=${encodeURIComponent(owner.recipeDetailFilename)}&version=${encodeURIComponent(version.version)}`)
        .then(async (response) => {
            const payload = await response.json();
            if (!response.ok || payload.status !== 'success' || !payload.data?.workflow) throw new Error('version diff request failed');
            return payload.data;
        })
        .then((historical) => {
            panel.replaceChildren();
            const changes = buildRecipeDiff(historical, recipe);
            if (diffIsEmpty(changes)) {
                appendText(panel, 'p', t('recipeDiffNoChanges'), 'anomalous-recipe-detail-muted');
                return;
            }
            appendText(panel, 'strong', `${t('recipeDiffSummary')} (${changes.length})`);
            const groups = new Map();
            for (const change of changes) {
                if (!groups.has(change.category)) groups.set(change.category, []);
                groups.get(change.category).push(change);
            }
            for (const [category, categoryChanges] of groups) {
                const group = document.createElement('section');
                group.className = 'anomalous-recipe-diff-group';
                appendText(group, 'h5', diffCategoryLabel(category));
                for (const change of categoryChanges) {
                    const row = document.createElement('article');
                    row.className = `anomalous-recipe-diff-row anomalous-recipe-diff-${change.kind}`;
                    const values = document.createElement('div');
                    values.className = 'anomalous-recipe-diff-values';
                    const marker = change.kind === 'added' ? '+' : change.kind === 'removed' ? '−' : '→';
                    appendText(row, 'span', marker, 'anomalous-recipe-diff-marker');
                    appendText(row, 'strong', change.label || change.key, 'anomalous-recipe-diff-label');
                    if (change.kind !== 'added') appendDiffValue(values, t('recipeDiffBefore'), change.before, 'before');
                    if (change.kind === 'changed') appendText(row, 'span', '→', 'anomalous-recipe-diff-arrow');
                    if (change.kind !== 'removed') appendDiffValue(values, t('recipeDiffAfter'), change.after, 'after');
                    row.appendChild(values);
                    group.appendChild(row);
                }
                panel.appendChild(group);
            }
        })
        .catch((error) => {
            console.error('Could not compare Workflow Recipe version:', error);
            panel.replaceChildren();
            appendText(panel, 'p', t('recipeDiffError'), 'anomalous-recipe-dialog-error');
        })
        .finally(() => {
            trigger.disabled = false;
            trigger.textContent = t('versionHideCompare');
        });
}

/** Why a version was kept, in words, into `parent` (a fix names its models by AMB's names). */
export function paintReason(parent, reason) {
    const kind = reason?.kind;
    if (kind === 'model_fix' && reason.fixes?.length) {
        appendText(parent, 'span', t('versionReasonFix'));
        reason.fixes.forEach((fix, at) => {
            if (at) appendText(parent, 'span', t('versionReasonFixAnd'));
            paintModelName(appendText(parent, 'span', fix.from, 'anomalous-ver-model is-old'), fix.from);
            appendText(parent, 'span', ' → ');
            paintModelName(appendText(parent, 'span', fix.to, 'anomalous-ver-model'), fix.to);
        });
        return;
    }
    appendText(parent, 'span', t({ workflow: 'versionReasonWorkflow', model_fix: 'versionReasonFixPlain', restore: 'versionReasonRestore' }[kind] || 'versionReasonOlder'));
}

async function restore(owner, version, onRestored) {
    if (!await anomalousConfirm(t('versionRestoreConfirm'))) return;
    try {
        const response = await fetch('/anomalous/restore_recipe_version', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: owner.recipeDetailFilename, version: version.version }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.status !== 'success') throw new Error(result.message || 'restore failed');
        await owner.refreshRecipes();
        onRestored(result);
    } catch (error) {
        console.error('Could not restore recipe version:', error);
        await anomalousAlert(t('recipeUpdateError'));
    }
}

/** A quiet bar over the versions while some repeat the one before (asked when drawn); "合并" sends the repeats to the
 * Recycle Bin and the details are drawn again (onRestored({ tidied })). */
async function repeatsBar(section, owner, onRestored) {
    const filename = owner.recipeDetailFilename;
    const answer = await fetch(`/anomalous/recipe_history?filename=${encodeURIComponent(filename)}`, { cache: 'no-store' })
        .then(response => response.json()).catch(() => null);
    const count = answer?.status === 'success' ? answer.repeats || 0 : 0;
    if (!count || !section.isConnected || owner.recipeDetailFilename !== filename) return;
    const bar = document.createElement('div');
    bar.className = 'anomalous-ver-tidy';
    bar.setAttribute('role', 'status');
    section.querySelector('.anomalous-ver-lead')?.after(bar);
    appendText(bar, 'span', t('versionRepeats', { count }));
    const merge = button(bar, t('versionTidy'), 'anomalous-ver-button');
    merge.onclick = async () => {
        merge.disabled = true;
        try {
            const response = await fetch('/anomalous/recipe_history_tidy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filename }) });
            const result = await response.json().catch(() => ({}));
            if (!response.ok || result.status !== 'success') throw new Error(result.message || `HTTP ${response.status}`);
            onRestored({ tidied: result.removed || 0 });
        } catch (error) {
            console.error('Could not merge the repeated versions:', error);
            await anomalousAlert(t('versionTidyFailed', { message: error.message }));
            merge.disabled = false;
        }
    };
}

/** Draws the versions of the shown workflow into `content`. */
export function renderVersions(content, owner, recipe, history, onRestored) {
    const section = appendText(content, 'section', '', 'anomalous-ver');
    appendText(section, 'h3', t('recipeHistory'), 'anomalous-ver-heading');
    appendText(section, 'p', t('versionLead'), 'anomalous-ver-lead');
    if ((history || []).length > 1) repeatsBar(section, owner, onRestored);
    const list = appendText(section, 'ol', '', 'anomalous-ver-list');
    const now = appendText(list, 'li', '', 'anomalous-ver-row is-current');
    const nowCopy = appendText(now, 'div', '', 'anomalous-ver-copy');
    appendText(nowCopy, 'strong', t('versionNow'), 'anomalous-ver-reason');
    appendText(nowCopy, 'span', t('versionNowTime', { time: dateText(recipe.updated_timestamp || recipe.timestamp) }), 'anomalous-ver-time');
    for (const version of history || []) {
        const row = appendText(list, 'li', '', 'anomalous-ver-row');
        const copy = appendText(row, 'div', '', 'anomalous-ver-copy');
        paintReason(appendText(copy, 'strong', '', 'anomalous-ver-reason'), version.reason);
        const time = dateText(version.archived_at || version.timestamp);
        const presets = version.reason?.presets ? ` · ${t('versionPresets', { count: version.reason.presets })}` : '';
        appendText(copy, 'span', `${t('versionKeptAt', { time })}${presets}`, 'anomalous-ver-time');
        const actions = appendText(row, 'div', '', 'anomalous-ver-actions');
        const compare = button(actions, t('recipeCompareVersion'), 'anomalous-ver-button');
        compare.onclick = () => {
            const open = row.querySelector('.anomalous-recipe-version-diff');
            if (open) {
                open.remove();
                compare.textContent = t('recipeCompareVersion');
                return;
            }
            compare.textContent = t('recipeDiffLoading');
            renderDiffPanel(row, owner, recipe, version, compare);
        };
        button(actions, t('recipeRestoreVersion'), 'anomalous-ver-button').onclick = () => restore(owner, version, onRestored);
    }
    if (!(history || []).length) appendText(section, 'p', t('recipeHistoryEmpty'), 'anomalous-ver-lead');
}
