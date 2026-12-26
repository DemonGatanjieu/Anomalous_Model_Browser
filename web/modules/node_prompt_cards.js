/**
 * The Prompts page's saved prompts ("My prompts", prompt_material_source.js) for Current node: among the prompts
 * offered for a node that is all prompt (ui_node_parameters.js), and saving that node's own as one. No DOM.
 */

import { loadPromptSourceCards, savePromptPair } from './prompt_material_source.js';
import { promptTitle } from './prompt_composition.js';

export { savePromptPair };

const sideOf = box => (box.role === 'negative' ? 'negative' : 'positive');

/**
 * `entries` (node_parameter_sets.js) with the saved prompts `cards`, newest first. A card goes to the box of `boxes`
 * (prompt_boxes.js) of its role, or to the only one; one whose words an entry has already is one more source of it.
 */
export function withCards(entries, cards, boxes) {
    const all = entries.map(entry => ({ ...entry, sources: [...entry.sources] }));
    for (const card of cards) {
        const box = boxes.find(item => item.role === card.role) || (boxes.length === 1 ? boxes[0] : null);
        if (!box || box.fed) continue; // a box fed by a link takes nothing
        const source = { kind: 'prompt', label: card.title, filename: card.filename, setFile: card.id, timestamp: card.timestamp };
        const known = all.find(entry => String(entry.values[box.index] ?? '').trim() === card.content
            && entry.values.every((value, index) => index === box.index || value === undefined || value === null));
        if (known) {
            known.sources.push(source);
            continue;
        }
        const values = [];
        values[box.index] = card.content;
        all.push({
            name: card.title, role: card.role, places: [{ title: '', nodeId: null }], timestamp: card.timestamp,
            values: Array.from(values), context: { promptRole: card.role }, sourceType: '', sources: [source],
        });
    }
    return all.sort((a, b) => b.timestamp - a.timestamp);
}

/** `entries` with every saved prompt; just `entries` when those cannot be read. */
export async function withSavedPrompts(entries, boxes, signal) {
    try {
        return withCards(entries, await loadPromptSourceCards(signal), boxes);
    } catch {
        return entries;
    }
}

/** What `boxes` hold as one saved prompt { positive, negative, title }; null with two boxes of one side, which it has no room for. */
export function promptPairOf(boxes) {
    const pair = { positive: '', negative: '' };
    if (new Set(boxes.map(sideOf)).size < boxes.length) return null;
    for (const box of boxes) pair[sideOf(box)] = String(box.widget.value ?? '').trim();
    const text = pair.positive || pair.negative;
    return { ...pair, title: promptTitle(text) || text.slice(0, 40) };
}
