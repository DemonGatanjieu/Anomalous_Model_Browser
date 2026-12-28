/**
 * "Examples & templates" on the Workflows page: one card that opens a window of two tabs. "AMB picks" are the
 * example workflows (api/example_workflows.py) by plan, each version with its note and a button that opens it
 * in a tab of its own, on a model and a picture that are here. A version that lacks a pack or a model says what,
 * a pack with the way into the Manager, and has no button. What holds for every version of a model family is
 * said once, above the first of them in a plan. "ComfyUI templates" browses ComfyUI's own templates installed
 * here (ui_official_templates.js), read once the tab is first opened. The tab last used opens again. The card
 * comes first, or it is lost under the user's own, and goes while the list is filtered.
 */

import { app } from "../../../scripts/app.js";
import { resolveLocale, translate as t } from './locales.js';
import { anomalousAlert } from './ui_dialog.js';
import { aiWindow } from './ui_ai_connect.js';
import { openPresetSheet } from './ui_ai_preset_sheet.js';
import { icon } from './ui_ai_icons.js';
import { openManager } from './ui_pack_usage.js';
import { appendText } from './ui_recipe_detail_dom.js';
import { createViewScope } from './ui_lifecycle.js';
import { templatesPanel } from './ui_official_templates.js';

const words = value => value?.[resolveLocale()] || value?.en || value?.zh || '';
const FAMILY_NOTES = { anima: 'recipeExampleNote_anima' };
const FAMILY_NAMES = { anima: 'Anima', moss: 'MOSS' };
const TAB_KEY = 'anomalous_examples_tab';

/** Puts `example` ({id, title, version}) on a tab of its own. */
export async function putExample(example) {
    const response = await fetch(`/anomalous/example_workflows?id=${encodeURIComponent(example.id)}`);
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.data?.workflow) throw new Error(payload.error || response.statusText);
    const tab = `${words(example.title)} ${words(example.version)}`.replace(/\s*\/\s*/g, ' '); // a tab's name is a path to ComfyUI
    await app.loadGraphData(payload.data.workflow, true, true, tab);
}

/** What `example` lacks: a pack is a button into the Manager, a model a word. */
function lacksLine(owner, example) {
    const line = document.createElement('div');
    line.className = 'anomalous-ai-block-lacks';
    for (const lack of example.lacks) {
        if (lack.model) {
            appendText(line, 'span', t(`recipeExampleLacks_${lack.model}`, { family: FAMILY_NAMES[example.family] }), 'anomalous-ai-block-lack');
            continue;
        }
        const pack = appendText(line, 'button', t('aiBlocksNeedsPack', { name: lack.pack }), 'anomalous-ai-block-lack is-pack');
        pack.type = 'button';
        pack.title = t('aiBlocksFindPack');
        pack.onclick = () => void openManager(owner, { name: lack.pack });
    }
    return line;
}

function exampleRow(owner, example, closeWindow) {
    const row = document.createElement('div');
    row.className = `anomalous-example${example.lacks.length ? ' is-missing' : ''}`;
    const text = appendText(row, 'div', '', 'anomalous-example-words');
    const head = appendText(text, 'div', '', 'anomalous-example-title');
    appendText(head, 'span', words(example.version));
    if (example.recommended) appendText(head, 'span', t('recipeExampleRecommended'), 'anomalous-example-badge');
    appendText(text, 'div', words(example.about), 'anomalous-example-about');
    if (example.lacks.length) {
        text.append(lacksLine(owner, example));
        return row;
    }
    const open = appendText(row, 'button', t('recipeOpenCanvas'), 'anomalous-example-open');
    open.type = 'button';
    open.onclick = async () => {
        open.disabled = true;
        try {
            await putExample(example);
            closeWindow();
            owner?.close?.();
        } catch (error) {
            open.disabled = false;
            await anomalousAlert(t('recipeOpenError'));
        }
    };
    return row;
}

function examplesBody(owner, payload, closeWindow) {
    const body = document.createElement('div');
    body.className = 'anomalous-examples';
    appendText(body, 'p', t('recipeExamplesHint'), 'anomalous-examples-hint');
    let plan = '';
    let noted = new Set();
    for (const example of payload.examples || []) {
        if (words(example.title) !== plan) {
            plan = words(example.title);
            noted = new Set();
            appendText(body, 'div', plan, 'anomalous-examples-plan');
        }
        if (FAMILY_NOTES[example.family] && !noted.has(example.family)) {
            noted.add(example.family);
            appendText(body, 'div', t(FAMILY_NOTES[example.family]), 'anomalous-examples-note');
        }
        body.append(exampleRow(owner, example, closeWindow));
    }
    return body;
}

function lastTab() {
    try { return localStorage.getItem(TAB_KEY) === 'templates' ? 'templates' : 'examples'; } catch { return 'examples'; }
}

/** The two tabs over their panels; arrow keys move between them, the selection follows. */
function tabs(panels, chosen) {
    const list = document.createElement('div');
    list.className = 'anomalous-examples-tabs';
    list.setAttribute('role', 'tablist');
    list.setAttribute('aria-label', t('recipeExamplesTitle'));
    const buttons = Object.entries(panels).map(([name, panel]) => {
        const tab = appendText(list, 'button', t(name === 'templates' ? 'recipeTabTemplates' : 'recipeTabExamples'), 'anomalous-examples-tab');
        Object.assign(tab, { type: 'button', id: `anomalous-examples-tab-${name}` });
        tab.setAttribute('role', 'tab');
        panel.node.setAttribute('role', 'tabpanel');
        panel.node.setAttribute('aria-labelledby', tab.id);
        tab.onclick = () => select(name);
        return [name, tab];
    });
    function select(name) {
        for (const [key, tab] of buttons) {
            const on = key === name;
            tab.setAttribute('aria-selected', String(on));
            tab.tabIndex = on ? 0 : -1;
            panels[key].node.hidden = !on;
            if (on) panels[key].shown();
        }
        try { localStorage.setItem(TAB_KEY, name); } catch { /* the first tab next time */ }
    }
    list.onkeydown = (event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        const at = buttons.findIndex(([, tab]) => tab === document.activeElement);
        const [name, tab] = buttons[(at + (event.key === 'ArrowRight' ? 1 : buttons.length - 1)) % buttons.length];
        tab.focus();
        select(name);
    };
    select(chosen);
    return list;
}

/** The window, on `template`'s details (`{name, title, thumb}`, a template the AI took) when given. */
async function showExamples(owner, template = null) {
    const response = await fetch('/anomalous/example_workflows');
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(response.statusText);
    const scope = createViewScope();
    let closeWindow = () => {};
    const closeAll = (alsoOwner) => {
        closeWindow();
        if (alsoOwner) owner?.close?.();
    };
    const templates = templatesPanel(owner, { closeAll, scope });
    let started = false;
    const panels = {
        examples: { node: examplesBody(owner, payload, () => closeWindow()), shown: () => {} },
        templates: { node: templates.node, shown: () => { if (!started) { started = true; void templates.start(); } } },
    };
    const body = document.createElement('div');
    body.className = 'anomalous-examples-window';
    body.append(tabs(panels, template ? 'templates' : lastTab()), panels.examples.node, panels.templates.node);
    closeWindow = aiWindow(t('recipeExamplesTitle'), body, () => scope.dispose());
    body.closest('.anomalous-ai-connect-dialog')?.classList.add('is-examples-window');
    if (template) templates.open({ name: template.name, display_title: words(template.title) || template.name, thumb: template.thumb });
}

/** The details of one of ComfyUI's templates (the co-pilot's mark on a template the AI took), over the page. */
export function showOfficialTemplate(owner, template) {
    showExamples(owner, template).catch(() => anomalousAlert(t('recipeLoadError')));
}

/** A card of the list that is no workflow: `mark` (a node), its name and line, what a press opens. */
function toolCard(mark, titleKey, bodyKey, open) {
    const card = document.createElement('article');
    card.className = 'anomalous-wf-card is-examples';
    const cover = document.createElement('div');
    cover.className = 'anomalous-wf-cover';
    cover.append(mark);
    const info = document.createElement('div');
    info.className = 'anomalous-wf-info';
    appendText(info, 'h3', t(titleKey), 'anomalous-wf-title');
    appendText(info, 'div', t(bodyKey), 'anomalous-wf-meta');
    card.append(cover, info);
    card.onclick = open;
    return card;
}

/** The examples' card; `owner`: the browser window. */
export const exampleCard = owner => toolCard(icon('blocks', 34), 'recipeExamplesTitle', 'recipeExamplesCard',
    () => showExamples(owner).catch(() => anomalousAlert(t('recipeLoadError'))));

/** "Run my preset", among the workflows it runs. */
export const presetCard = owner => toolCard(icon('workflows', 34), 'aiStart_preset_title', 'homeCardPresetBody', () => void openPresetSheet(owner));
