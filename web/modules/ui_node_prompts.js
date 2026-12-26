/**
 * The current-node panel's prompts: the text of each prompt box of the node (prompt_boxes.js), with its role and
 * name where there are several or none is known. They follow the canvas, and are edited in Prompt Studio, which a
 * press on one or the section's button opens on this node. A box fed by a link shows the text that is used, where it is
 * written, or says which node it comes from.
 */

import { api } from '../../../scripts/api.js';
import { translate as t } from './locales.js';
import { materialNodeHeading } from './material_inspector.js';
import { promptPlaces } from './prompt_boxes.js';
import { button, el } from './ui_dom.js';

const ROLE_KEYS = { positive: 'recipePromptRolePositive', negative: 'recipePromptRoleNegative', both: 'recipePromptRoleBoth' };

/** Appends the prompts section for `node` to `container`, when the node has prompt boxes; it ends with `signal`. */
export function renderNodePrompts(owner, node, container, signal) {
    const places = promptPlaces(node);
    if (!places.length) return;
    const open = () => void owner.openPromptStudio();
    const section = el('section', 'anomalous-node-section');
    const head = el('div', 'anomalous-node-section-head');
    head.append(el('h3', '', t('currentNodePrompts')), button('anomalous-node-btn is-main', t('currentNodeEditInStudio'), open));
    const rows = places.map((place) => {
        const { box, role, into } = place;
        const from = into && place.node ? `${materialNodeHeading(place.node) || place.node.type} #${place.node.id}` : '';
        const row = button('anomalous-node-prompt', '', open, t('currentNodeEditInStudio'));
        if (places.length > 1 || !role || from) {
            const top = el('span', 'anomalous-node-param-head');
            top.append(el('span', `anomalous-node-param-role is-${role || 'plain'}`, t(ROLE_KEYS[role] || 'currentNodePromptPlain')),
                el('span', 'anomalous-node-prompt-name', from ? t('currentNodePromptFrom', { node: from }) : box?.name || ''));
            row.append(top);
        }
        const text = el('span', 'anomalous-node-prompt-text');
        row.append(text);
        return { box, row, text };
    });
    const paint = () => {
        for (const { box, text } of rows) {
            const value = String(box?.widget.value ?? '').trim();
            text.textContent = value || t(box ? 'currentNodePromptEmpty' : 'currentNodePromptMade');
            text.classList.toggle('is-empty', !value);
        }
    };
    paint();
    api.addEventListener('graphChanged', paint, { signal });
    section.append(head, ...rows.map(({ row }) => row));
    container.append(section);
}
