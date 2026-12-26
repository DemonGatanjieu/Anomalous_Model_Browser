/**
 * Prompt Studio's content (the Prompts page or the drawer beside the canvas, ui_prompt_composer.js): the prompt boxes
 * (ui_prompt_target.js) first and largest, the words to add beside them, or under them where it is narrow
 * (ui_prompt_materials.js: the model's packs, the saved cards, the common ones; a clicked card opens there as a
 * reference to take its tags one by one, ui_prompt_reference.js). One line over the boxes holds everything else: what is
 * edited, the view switch (tags or the whole text), the language tags' meanings are shown in (or none), the translation
 * source (ui_translation_source.js), Undo, and on the page "Beside the canvas" (and "Pages" beside the job sheet, its
 * rail folded away), in the drawer its dock side, "Back to the window" and Close. Save on a box keeps its text as a card
 * under My prompts. While it edits a job sheet frame (ui_prompt_target.js, job_sheet_link.js) it is in the job sheet's
 * focus look: the frame named beside a stripe of the sheet's colour, the column of words to add folded away behind
 * "Words to add ▸" (their row where it is narrow stays), and Save to the library keeping every box of the frame with words, grouped under the workflow's name.
 * The view and the meaning language are remembered in this browser.
 */

import { translate as t } from './locales.js';
import { GLOSS_LANGUAGES } from './prompt_gloss.js';
import { promptTitle } from './prompt_composition.js';
import { savePromptFrame, savePromptPair } from './prompt_material_source.js';
import { anomalousPrompt } from './ui_dialog.js';
import { button as domButton, el } from './ui_dom.js';
import { createPromptMaterials } from './ui_prompt_materials.js';
import { createPromptReference } from './ui_prompt_reference.js';
import { createPromptTarget } from './ui_prompt_target.js';
import { createTranslationSource } from './ui_translation_source.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const PREFS_KEY = 'anomalous_prompt_studio_prefs';
const ARROW_RIGHT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>';
const ARROW_LEFT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>';

const button = (className, label, title, onClick) => domButton(className, label, onClick, title);

function loadPrefs() {
    try {
        const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
        // An older switch kept only "Chinese on".
        const lang = saved.glossLang ?? (saved.gloss === true ? 'zh-CN' : '');
        return { view: saved.view === 'text' ? 'text' : 'tags', glossLang: GLOSS_LANGUAGES.some(([code]) => code === lang) ? lang : '',
            tab: ['model', 'saved', 'presets'].includes(saved.tab) ? saved.tab : '' };
    } catch {
        return { view: 'tags', glossLang: '', tab: '' };
    }
}

function savePrefs({ view, glossLang, tab }) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify({ view, glossLang, tab })); } catch { /* remembered for this visit only */ }
}

/**
 * Fills `drawer` (the page's host or the drawer). `mode`: 'page' (`onDock()` moves it beside the
 * canvas) or 'docked' (`onToggleDockSide()` moves the drawer and returns whether it is now on the
 * left, `onUndock()` brings it back to the page, `onClose()` closes it).
 */
export function createPromptWorkbench(owner, drawer, scope, { mode = 'docked', onClose, onToggleDockSide, onDock, onUndock }) {
    const prefs = loadPrefs();

    const view = el('section', 'anomalous-ps');
    const tools = el('div', 'anomalous-ps-bar');
    const place = el('div', 'anomalous-ps-place');

    const viewSwitch = el('div', 'anomalous-ps-switch');
    viewSwitch.setAttribute('role', 'group');
    viewSwitch.title = t('promptStudioViewHint');
    const viewButtons = ['tags', 'text'].map(mode => {
        const item = button('anomalous-ps-switch-btn', t(mode === 'tags' ? 'promptStudioViewTags' : 'promptStudioViewText'), '', () => {
            prefs.view = mode;
            savePrefs(prefs);
            drawSwitches();
            target.render();
        });
        item.dataset.mode = mode;
        return item;
    });
    viewSwitch.append(...viewButtons);
    tools.append(viewSwitch);

    const glossPicker = el('select', 'anomalous-ps-gloss');
    glossPicker.title = t('promptStudioGlossHint');
    glossPicker.setAttribute('aria-label', t('promptStudioGlossHint'));
    glossPicker.append(new Option(t('promptStudioGlossOff'), ''),
        ...GLOSS_LANGUAGES.map(([code, name]) => new Option(t('promptStudioGlossIn', { language: name }), code)));
    glossPicker.onchange = () => {
        prefs.glossLang = glossPicker.value;
        savePrefs(prefs);
        drawSwitches();
        target.render();
        reference.render();
    };
    tools.append(glossPicker, createTranslationSource({ owner, scope }));

    // A job sheet frame edited: the cards fold away behind this, to open when wanted.
    const library = button('anomalous-ps-mini anomalous-ps-library', '', t('promptStudioLibraryHint'), () => {
        view.classList.toggle('is-library-open');
        drawLibrary();
    });
    const drawLibrary = () => {
        const open = view.classList.contains('is-library-open');
        library.textContent = t(open ? 'promptStudioLibraryHide' : 'promptStudioLibraryShow');
        library.setAttribute('aria-expanded', String(open));
    };
    library.hidden = true;
    tools.prepend(library);
    const focusFrame = (on) => {
        view.classList.toggle('is-sheet-focus', on);
        if (!on) view.classList.remove('is-library-open');
        library.hidden = !on;
        drawLibrary();
    };

    if (mode === 'page') {
        // Beside the job sheet the page folds the rail away (54-job-sheet.css): this shows it, to go to another page.
        place.append(button('anomalous-ps-mini anomalous-ps-pages', t('promptStudioPages'), t('promptStudioPagesHint'), () => owner.peekRail?.()),
            button('anomalous-ps-mini', t('promptStudioDock'), t('promptStudioDockHint'), onDock));
    } else {
        const dock = button('anomalous-ps-icon', '', '', () => {
            onToggleDockSide();
            drawDock();
        });
        const drawDock = () => {
            const left = drawer.classList.contains('is-dock-left');
            dock.innerHTML = left ? ARROW_RIGHT : ARROW_LEFT;
            dock.title = t(left ? 'promptStudioDockRight' : 'promptStudioDockLeft');
        };
        drawDock();
        place.append(dock, button('anomalous-ps-mini', t('promptStudioUndock'), t('promptStudioUndockHint'), onUndock),
            button('anomalous-ps-icon anomalous-ps-close', '✕', t('close'), onClose));
    }

    function drawSwitches() {
        for (const item of viewButtons) item.classList.toggle('is-active', item.dataset.mode === prefs.view);
        glossPicker.value = prefs.glossLang;
        glossPicker.classList.toggle('is-active', Boolean(prefs.glossLang));
    }
    drawSwitches();

    const grid = el('div', 'anomalous-ps-grid');
    view.append(grid);
    drawer.append(view);

    async function save(positive, negative) {
        const name = String(await anomalousPrompt(t('promptStudioSaveName'), promptTitle(positive || negative), t('promptStudioSave')) || '').trim();
        if (!name || scope.signal.aborted) return;
        try {
            const result = await savePromptPair({ name, positive, negative });
            showWorkbenchToast(result.status === 'duplicate' ? t('promptStudioSavedBefore', { name: result.name }) : t('promptStudioSaved', { name }));
            if (!scope.signal.aborted) void deck.sync();
        } catch {
            showWorkbenchToast(t('promptStudioSaveFailed'));
        }
    }

    /** A job sheet frame kept: every box with words, under its workflow's name (prompt_material_source.js). */
    async function saveFrame({ cards, name: offered, group }) {
        if (!cards.length) { showWorkbenchToast(t('promptStudioFrameEmpty')); return; }
        const name = String(await anomalousPrompt(t('promptStudioSaveName'), offered, t('promptStudioSave')) || '').trim();
        if (!name || scope.signal.aborted) return;
        try {
            const { saved, duplicate } = await savePromptFrame({ name, group, cards });
            showWorkbenchToast(saved ? t('promptStudioSavedFrame', { name, count: saved, group: group || t('promptDeckSaved') })
                + (duplicate ? t('promptStudioSavedFrameBefore', { count: duplicate }) : '') : t('promptStudioSavedBefore', { name }));
            if (!scope.signal.aborted) void deck.sync();
        } catch {
            showWorkbenchToast(t('promptStudioSaveFailed'));
        }
    }

    const target = createPromptTarget(grid, { owner, drawer, scope, prefs, tools, place, onFrame: focusFrame, onSaveFrame: saveFrame,
        onSave: (content, role) => save(role === 'negative' ? '' : content, role === 'negative' ? content : '') });
    const deck = createPromptMaterials(grid, { drawer, scope, target, prefs, savePrefs: () => savePrefs(prefs),
        onPick: card => reference.open(card),
        onAdd: card => void target.addCard(card) });
    const reference = createPromptReference(grid, { scope, prefs, target, onShow: (open) => { deck.element.hidden = open; } });
}