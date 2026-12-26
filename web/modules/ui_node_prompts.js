/**
 * The current-node panel's prompts: the text of each prompt box of the node (prompt_boxes.js), with its role and
 * name where there are several or none is known. They follow the canvas, and are edited in Prompt Studio, which a
 * press on one or the section's button opens on this node.
 */

import { api } from '../../../scripts/api.js';
import { translate as t } from './locales.js';
import { promptBoxes } from './prompt_boxes.js';
import { button, el } from './ui_dom.js';

const ROLE_KEYS = { positive: 'recipePromptRolePositive', negative: 'recipePromptRoleNegative', both: 'recipePromptRoleBoth' };

/** Appends the prompts section for `node` to `container`, when the node has prompt boxes; it ends with `signal`. */
export function renderNodePrompts(owner, node, container, signal) {
    const boxes = promptBoxes(node);
    if (!boxes.length) return;
    const open = () => void owner.openPromptStudio();
    const section = el('section', 'anomalous-node-section');
    const head = el('div', 'anomalous-node-section-head');
    head.append(el('h3', '', t('currentNodePrompts')), button('anomalous-node-btn is-main', t('currentNodeEditInStudio'), open));
    const rows = boxes.map((box) => {
        const row = button('anomalous-node-prompt', '', open, t('currentNodeEditInStudio'));
        if (boxes.length > 1 || !box.role) {
            const top = el('span', 'anomalous-node-param-head');
            top.append(el('span', `anomalous-node-param-role is-${box.role || 'plain'}`, t(ROLE_KEYS[box.role] || 'currentNodePromptPlain')),
                el('span', 'anomalous-node-prompt-name', box.name));
            row.append(top);
        }
        const text = el('span', 'anomalous-node-prompt-text');
        row.append(text);
        return { box, row, text };
    });
    const paint = () => {
        for (const { box, text } of rows) {
            const value = String(box.widget.value ?? '').trim();
            text.textContent = value || t('currentNodePromptEmpty');
            text.classList.toggle('is-empty', !value);
        }
    };
    paint();
    api.addEventListener('graphChanged', paint, { signal });
    section.append(head, ...rows.map(({ row }) => row));
    container.append(section);
}
