/**
 * A combo's (搭配) editor under the page's bar, which has its name (ui_combo_head.js): its picture and the pictures made with
 * it on the left, what it is of and the user's note at the top of the right (ui_combo_side.js), then its prompt as tags
 * (ui_combo_prompts.js) and its models as cards (ui_combo_models.js), a node-structure combo's own slots
 * (ui_combo_structure.js); one above the other where it is narrow. Every change saves itself.
 */

import { STRUCTURED } from './combo_slots.js';
import { drawComboTitle } from './ui_combo_head.js';
import { createComboModels } from './ui_combo_models.js';
import { createComboPrompts } from './ui_combo_prompts.js';
import { createComboAbout, createComboSide } from './ui_combo_side.js';
import { renderStructuredCombo } from './ui_combo_structure.js';
import { createComboWords } from './ui_combo_words.js';
import { createViewScope } from './ui_lifecycle.js';
import { el } from './ui_dom.js';

/** Draws `this.currentNotebook` (`this` is the browser). `this.comboPrompts` is its prompt side while it is open. */
export function renderNotebookEditor() {
    this.comboScope?.dispose();
    this.comboPrompts = null;
    this.nbEditor.placementValues = null;
    this.nbEditor.replaceChildren();
    const note = this.currentNotebook;
    if (!note) return;
    const scope = this.comboScope = createViewScope();
    const data = note.data ||= {};
    drawComboTitle(this, this.comboTitle, note);

    const columns = el('div', 'amb-combo-columns');
    const main = el('div', 'amb-combo-column');
    main.append(createComboAbout(this, note));
    columns.append(createComboSide(this, note, scope), main);
    this.nbEditor.append(columns);
    const promptsOf = boxes => (boxes.length ? createComboPrompts(this, note, boxes, { scope, onText: () => words.mark() }) : null);
    const words = createComboWords({ scope, positive: () => this.comboPrompts?.positive() ?? null, onPacks: packs => this.comboPrompts?.markPacks(packs) });
    if (data.kind === STRUCTURED) {
        renderStructuredCombo(this, main, note, { words, promptsOf });
        return;
    }
    const box = (role, key) => ({ role, name: '', read: () => data[key] || '', write: (value) => { data[key] = value; } });
    this.comboPrompts = promptsOf([box('positive', 'promptEn'), ...(data.promptNegative ? [box('negative', 'promptNegative')] : [])]);
    main.append(this.comboPrompts.element, createComboModels(this, note, words));
}
