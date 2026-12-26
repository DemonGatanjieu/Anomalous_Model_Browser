/**
 * A combo's (搭配) editor under the page's bar, which has its name (ui_combo_head.js): its models as cards
 * (ui_combo_models.js) and its prompt as tags beside them (ui_combo_prompts.js), one above the other where it is narrow.
 * A node-structure combo has the same two columns with its own slots (ui_combo_structure.js). Every change saves itself.
 */

import { STRUCTURED } from './combo_slots.js';
import { drawComboTitle } from './ui_combo_head.js';
import { createComboModels } from './ui_combo_models.js';
import { createComboPrompts } from './ui_combo_prompts.js';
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
    this.nbEditor.append(columns);
    const promptsOf = boxes => (boxes.length ? createComboPrompts(this, note, boxes, { scope, onText: () => words.mark() }) : null);
    const words = createComboWords({ scope, positive: () => this.comboPrompts?.positive() ?? null, onPacks: packs => this.comboPrompts?.markPacks(packs) });
    if (data.kind === STRUCTURED) {
        renderStructuredCombo(this, columns, note, { words, promptsOf });
        return;
    }
    this.comboPrompts = promptsOf([{ role: 'positive', name: '', read: () => data.promptEn || '', write: (value) => { data.promptEn = value; } }]);
    columns.append(this.comboPrompts.element);
    columns.prepend(createComboModels(this, note, words));
}
