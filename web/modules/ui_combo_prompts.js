/**
 * The prompts of a combo in its editor: a box each (ui_prompt_box_editor.js, the Prompts page's own), shown as tags with
 * their meanings or as the whole text (ui_prompt_view.js), and Undo for what was changed here. A change saves the combo.
 */

import { translate as t } from './locales.js';
import { comboPart } from './ui_combo_card.js';
import { scheduleComboSave } from './ui_notebooks.js';
import { createPromptBoxEditor } from './ui_prompt_box_editor.js';
import { createPromptView, loadPromptPrefs } from './ui_prompt_view.js';
import { button, el } from './ui_dom.js';

const MAX_UNDO = 50;

/**
 * `boxes` are [{ role, name, read(), write(value) }]; `onText()` hears every change. Returns { element, positive() (the
 * editor of the positive box, else of the only plain one, or null), markPacks(packs) (the word packs to frame),
 * settle() (what was typed is in) }.
 */
export function createComboPrompts(ctx, note, boxes, { scope, onText }) {
    const prefs = loadPromptPrefs();
    let history = [];
    const undo = button('anomalous-ps-mini', t('promptStudioUndo'), () => {
        history.pop()?.();
        undo.hidden = !history.length;
        editors.forEach(editor => editor.render());
        onText();
    });
    undo.hidden = true;
    const editors = boxes.map(({ role, name, read, write }) => createPromptBoxEditor({
        role, name, getValue: read, prefs, scope, drawer: ctx.nbEditor, refuse: () => '',
        write(value) {
            const before = read();
            const put = (text) => {
                write(text);
                scheduleComboSave(ctx, note);
            };
            put(value);
            history = [...history.slice(1 - MAX_UNDO), () => put(before)];
            undo.hidden = false;
            queueMicrotask(onText); // once the box is drawn with it
        },
    }));
    const plain = editors.filter(editor => editor.role !== 'negative');
    const host = el('div', 'amb-combo-boxes');
    host.append(...editors.map(editor => editor.element));
    editors.forEach(editor => editor.render());
    return {
        element: comboPart('is-prompts', t('comboGroupPrompts'), editors.length,
            [...createPromptView(prefs, () => editors.forEach(editor => editor.render())), undo], host),
        positive: () => editors.find(editor => editor.role === 'positive') || (plain.length === 1 ? plain[0] : null),
        markPacks(packs) {
            prefs.wordPacks = packs;
            editors.forEach(editor => editor.refresh(true));
        },
        settle: () => Promise.all(editors.map(editor => editor.settle())),
    };
}
