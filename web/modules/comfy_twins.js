/**
 * Which of ComfyUI's own workflows (api/comfy_workflows.py) and AMB's cards are the same one: of one name and with the
 * values the card has now, or had before AMB changed it (`earlier_signatures`); or, changed in ComfyUI since, still of the
 * very name and with the workflow's own id. The id alone says little: what grew out of one workflow all has it. No DOM.
 */

import { cardName } from './comfy_card.js';

/** A workflow's name to compare: without the number of a copy (as api/comfy_workflows.py _bare). */
const bare = name => cardName(name).replace(/\s*\(\d+\)$/, '').toLowerCase();
const valuesKey = (name, signature) => (signature ? `${bare(name)}\n${signature}` : '');
const idKey = (name, id) => (id ? `${cardName(name).toLowerCase()}\n${id}` : '');

/** AMB's cards `records`, newer first, by ComfyUI's workflows: row => { card, state }; `state`: 'same' as the card is now, as it was 'before' AMB changed it, or 'apart', changed in ComfyUI. */
export function pairing(records) {
    const by = { same: new Map(), before: new Map(), apart: new Map() };
    const note = (state, key, card) => { if (key && !by[state].has(key)) by[state].set(key, card); };
    for (const card of records) {
        const { name, parameter_signature: signature, earlier_signatures: earlier = [], workflow_id: id } = card.data || {};
        note('same', valuesKey(name, signature?.value), card);
        for (const one of earlier) note('before', valuesKey(name, one), card);
        note('apart', idKey(name, id), card);
    }
    return (row) => {
        const values = valuesKey(row.name, row.signature);
        const keys = { same: values, before: values, apart: row.signature ? idKey(row.name, row.id) : '' };
        const state = Object.keys(keys).find(one => by[one].has(keys[one])) || '';
        return { card: state ? by[state].get(keys[state]) : null, state };
    };
}

/** ComfyUI's workflows `flows` that are card `filename` too: [{ row, state }]. */
export function twinsOf(records, flows, filename) {
    const pair = pairing(records || []);
    return (flows || []).map(row => ({ row, ...pair(row) })).filter(({ card }) => card?.filename === filename);
}
