/**
 * A workflow's own information in its details: the name in the bar, the models' state as a
 * dot and a word, and the notes (without any, what its flow does) and tags under its
 * default values (ui_recipe_set_view.js).
 * Name, notes and tags are edited in place (Enter or leaving the box saves, Esc keeps them).
 */

import { translate as t } from "./locales.js";
import { appendCopyButton, appendText, button, dateText } from "./ui_recipe_detail_dom.js";
import { updateRecipeMetadata } from "./ui_recipe_metadata.js";
import { paintFlowSummary } from "./ui_recipe_flow.js";
import { missingCounts } from "./workflow_model_fix.js";
import { missingNodeTypes } from "./missing_nodes.js";


/** Whether `recipe`, a part of a workflow, is put beside what the canvas holds; one with subgraphs opens by itself. */
export const isAppended = recipe => recipe?.workflow_scope === 'partial' && !recipe.workflow?.definitions?.subgraphs?.length;

export const recipeCanvasActionLabel = recipe => t(isAppended(recipe) ? 'recipeAppendCanvas' : 'recipeOpenCanvas');

function beginInlineEdit(owner, recipe, container, field, renderValue, options = {}) {
    const editor = document.createElement('div');
    editor.className = `anomalous-recipe-inline-editor${options.multiline ? ' is-multiline' : ''}`;
    const input = document.createElement(options.multiline ? 'textarea' : 'input');
    input.className = 'anomalous-recipe-inline-input';
    input.value = Array.isArray(recipe[field]) ? recipe[field].join(', ') : String(recipe[field] || '');
    if (!options.multiline) input.type = 'text';
    if (options.maxLength) input.maxLength = options.maxLength;
    if (options.multiline) input.rows = Math.max(3, Math.min(10, input.value.split('\n').length));
    
    let finished = false;
    
    const restore = () => {
        if (finished) return;
        finished = true;
        renderValue(container);
    };
    
    const commit = async () => {
        if (finished) return;
        const raw = input.value.trim();
        const value = options.parse ? options.parse(raw) : raw;
        if (options.required && !value) {
            input.focus();
            return;
        }
        finished = true;
        input.disabled = true;
        
        // Simple visual feedback during save
        input.style.opacity = '0.5';
        try {
            await updateRecipeMetadata(owner, recipe, { [field]: value });
            renderValue(container);
        } catch (error) {
            console.error('Could not update inline recipe metadata:', error);
            finished = false;
            input.disabled = false;
            input.style.opacity = '1';
            input.focus();
        }
    };
    
    input.addEventListener('blur', () => void commit());
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            restore();
        } else if (event.key === 'Enter' && (!options.multiline || event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            void commit();
        }
    });
    
    editor.appendChild(input);
    container.replaceChildren(editor);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
}

export function renderInlineTitle(parent, owner, recipe) {
    parent.replaceChildren();
    const title = button(parent, recipe.name || t('recipeUntitled'), 'anomalous-recipe-inline-title');
    title.title = t('recipeInlineEditName');
    title.onclick = () => beginInlineEdit(
        owner,
        recipe,
        parent,
        'name',
        (target) => renderInlineTitle(target, owner, recipe),
        { maxLength: 120, required: true },
    );
}

/** The notes, edited in place; without any, what `flow` does (workflow_summary.js), else a line to write some. */
function renderInlineNotes(parent, owner, recipe, flow) {
    parent.replaceChildren();
    const notes = appendText(
        parent,
        'p',
        recipe.notes || t('recipeDetailNoNotes'),
        'anomalous-recipe-detail-muted anomalous-recipe-inline-editable',
    );
    notes.title = t('recipeInlineEditNotes');
    if (!recipe.notes && flow && paintFlowSummary(notes, flow)) {
        notes.classList.add('anomalous-wfd-summary');
        notes.title = t('workflowSumHint');
    }
    notes.onclick = () => beginInlineEdit(
        owner,
        recipe,
        parent,
        'notes',
        (target) => renderInlineNotes(target, owner, recipe, flow),
        { multiline: true, maxLength: 5000 },
    );
    if (recipe.notes) appendCopyButton(parent, recipe.notes);
}

function renderInlineTags(parent, owner, recipe) {
    parent.replaceChildren();
    for (const tag of recipe.tags || []) appendText(parent, 'span', tag, 'anomalous-recipe-badge anomalous-recipe-badge-tag');
    const edit = button(parent, t('recipeInlineEditTags'), 'anomalous-recipe-inline-edit-button');
    edit.onclick = () => beginInlineEdit(
        owner,
        recipe,
        parent,
        'tags',
        (target) => renderInlineTags(target, owner, recipe),
        {
            maxLength: 300,
            parse: (value) => [...new Set(value.split(',').map((tag) => tag.trim()).filter(Boolean))].slice(0, 20),
        },
    );
}

/** What the workflow lacks here, models and nodes, after a dot; what to do about it in the tooltip. `version`: it is a kept version, and it says so, without the alarm; `show`: a press shows the missing models. */
export function renderReadiness(parent, recipe, references, { version = false, show = null } = {}) {
    const checked = references.some((ref) => ref.currentAvailability);
    const { missing, found } = missingCounts(references);
    const missingNodes = missingNodeTypes(recipe.workflow);
    const state = !references.length ? 'ready' : !checked ? 'checking' : missing ? 'missing' : 'ready';
    const key = !references.length ? 'recipeStatusNoModels' : { checking: 'recipeStatusChecking', missing: 'recipeStatusMissing', ready: 'recipeStatusReady' }[state];
    const line = document.createElement(show && missing ? 'button' : 'span');
    if (show && missing) Object.assign(line, { type: 'button', onclick: show });
    line.className = `anomalous-wfd-status is-${missingNodes.length ? 'missing' : state}${version ? ' is-old' : ''}`;
    appendText(line, 'span', '', 'anomalous-wfd-status-dot');
    const nodes = missingNodes.length ? t('recipeMissingNodes', { count: missingNodes.length, names: missingNodes.join(t('listSeparator')) }) : '';
    const label = [nodes && state === 'ready' ? '' : t(found ? 'recipeStatusMissingFound' : key, { count: missing, found }), nodes].filter(Boolean).join(' · ');
    appendText(line, 'span', version ? t('versionStatus', { status: label }) : label, 'anomalous-wfd-status-text');
    const notes = [missing ? t(found ? 'recipeMissingHintFound' : 'recipeMissingHint') : '', nodes && `${nodes}\n${t('recipeMissingNodesHint')}`];
    line.title = notes.filter(Boolean).join('\n') || label;
    parent.appendChild(line);
    return line;
}

/** Notes (`flow` says what it does while there are none) and tags (each edited in place) and when it was last saved. */
export function renderRecipeInfo(parent, owner, recipe, flow = null) {
    const info = document.createElement('div');
    info.className = 'anomalous-wfd-section anomalous-wfd-info';
    const notes = document.createElement('div');
    notes.className = 'anomalous-recipe-detail-notes';
    renderInlineNotes(notes, owner, recipe, flow);
    const tags = document.createElement('div');
    tags.className = 'anomalous-recipe-tags anomalous-recipe-detail-tags';
    renderInlineTags(tags, owner, recipe);
    info.append(notes, tags);
    appendText(info, 'small', `${t('recipeDetailUpdated')}: ${dateText(recipe.updated_timestamp || recipe.timestamp)}`, 'anomalous-wfd-muted');
    parent.appendChild(info);
}