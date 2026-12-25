/**
 * What 比一比 on a workflow's page compares and how the pictures are told apart (no DOM, no requests): the sets one
 * may put side by side (the workflow's own values, its presets, and what was changed on the page: all of it, and each
 * change alone), the values that differ between those chosen, the pairs shown two at a time and who won them.
 */

import { editedOver } from './page_edits.js';

export const MAX_SETS = 6;
const ALONE = 3; // changes shown each alone when the bar asks for a comparison; more would be too many pictures
export const SEVERAL = 3; // pictures of each set when more than one seed is asked for

const single = new WeakMap(); // the changed values → the sets of its changes alone, the same objects each time

/** `place` (save_back_changes.js) as a name that stays when other changes come and go. */
const placeKey = ({ node, row, part = '' }) => `${node}:${row.index}:${part}`;

/** The edits that make only the change at `places` of `draft`, over `saved`'s values. */
function editsOfOne(saved, draft, places) {
    const boxes = data => new Map(data.workflow.nodes.map(node => [String(node.id), node]));
    const [was, now] = [boxes(saved), boxes(draft)];
    return places.map(({ node: id, row, part }) => {
        const node = now.get(String(id));
        const value = node.widgets_values[row.index];
        return { node: node.id, type: node.type, index: row.index, name: row.name, value: part ? { ...was.get(String(id)).widgets_values[row.index], [part]: value[part] } : value };
    });
}

/**
 * The sets there are, in the order they stand: [{ id, name, data, preset, change }]. `own`, `presets` ([{ filename, name, data }]);
 * `draft`: the changed values on the page ({ name, data, saved }) or null, `savedData` what they were changed from and
 * `found` those changes (wholeChanges); `words(change)` names one alone. `preset`: a saved preset's file, null: the own
 * values; `change`: 'all' or one change of the draft, not saved yet.
 */
export function setsOf({ own, ownName, presets, draft, draftName, savedData, found, words }) {
    const sets = [{ id: 'own', name: ownName, data: own, preset: null, change: '' }, ...presets.map(set => ({ id: `set:${set.filename}`, name: set.name, data: set.data, preset: set.filename, change: '' }))];
    if (!draft) return sets;
    if (!single.has(draft.data)) {
        const said = new Map(); // two LoRAs changed: the second says it is the second
        const alone = found.changes.length < 2 ? [] : found.changes.map((change) => {
            const places = found.places.get(change);
            const name = words(change);
            said.set(name, (said.get(name) || 0) + 1);
            return { id: `change:${placeKey(places[0])}`, name: said.get(name) > 1 ? `${name} (${said.get(name)})` : name, data: editedOver({ ...savedData }, editsOfOne(savedData, draft.data, places)), preset: null, change: 'one' };
        }).filter(set => set.data);
        single.set(draft.data, alone);
    }
    return [...sets, ...single.get(draft.data), { id: 'draft', name: draftName, data: draft.data, preset: null, change: 'all' }];
}

/** What is chosen when the page opens: with changes, what they were changed from, up to three of them alone, and all; else the set shown and the own values, or the newest preset. */
export function firstChoice(sets, shown) {
    const base = shown ? `set:${shown}` : 'own';
    const alone = sets.filter(set => set.change === 'one').map(set => set.id);
    if (sets.some(set => set.id === 'draft')) return [base, ...(alone.length <= ALONE ? alone : []), 'draft'];
    const other = sets.find(set => set.id !== base);
    return shown ? ['own', base] : other ? [base, other.id] : [base];
}

/** The chosen ids still there, in the order the sets stand, the one compared with first. */
export function chosenSets(sets, picked) {
    const there = sets.filter(set => picked.includes(set.id));
    const first = there.findIndex(set => set.id === picked[0]);
    return first > 0 ? [there[first], ...there.filter((_, at) => at !== first)] : there;
}

/**
 * The changes to write at each set: what it has unlike the first (`between(a, b)`: the changes from one's data to
 * the other's), and at the first its own value of whatever any other changes.
 */
export function valuesUnder(sets, between) {
    const [first, ...others] = sets;
    if (!first) return [];
    const lists = others.map(set => between(first.data, set.data));
    const mine = new Map();
    for (const change of lists.flat()) {
        if (change.nodes || ['wiring', 'place', 'text'].includes(change.kind)) continue; // a long text says only that it differs
        const back = change.kind === 'switch' ? { ...change, on: !change.on } : { ...change, from: change.to, to: change.from, was: change.now, now: change.was };
        const key = JSON.stringify([change.kind, change.label, change.from ?? change.was ?? change.file]);
        if (!mine.has(key)) mine.set(key, back);
    }
    return [[...mine.values()], ...lists];
}

/** The seeds of picture `time` of each set: the first ones and the next numbers. */
export const seedsAt = (seeds, time) => seeds.map(seed => seed + time);

/** The pairs to look at two at a time: [{ time, sides: [set, set] }], a side by chance. Two sets meet at every seed, more once each, the seeds taking turns. */
export function pairsOf(count, times, random = Math.random) {
    const pairs = [];
    const add = (a, b, time) => pairs.push({ time, sides: random() < 0.5 ? [a, b] : [b, a] });
    if (count === 2) for (let time = 0; time < times; time += 1) add(0, 1, time);
    else for (let a = 0; a < count; a += 1) for (let b = a + 1; b < count; b += 1) add(a, b, pairs.length % times);
    for (let at = pairs.length - 1; at > 0; at -= 1) { // shuffled
        const other = Math.floor(random() * (at + 1));
        [pairs[at], pairs[other]] = [pairs[other], pairs[at]];
    }
    return pairs;
}

/** How the sets did, best first: [{ set, points, wins, met }]. `answers`: each pair's 0 (left), 1 (right) or null (much the same); a draw is half a point to both. */
export function standings(count, pairs, answers) {
    const rows = Array.from({ length: count }, (_, set) => ({ set, points: 0, wins: 0, met: 0 }));
    answers.forEach((answer, at) => pairs[at].sides.forEach((set, side) => {
        rows[set].met += 1;
        rows[set].points += answer === null ? 0.5 : Number(answer === side);
        rows[set].wins += Number(answer === side);
    }));
    const share = row => (row.met ? row.points / row.met : -1);
    return rows.sort((a, b) => share(b) - share(a) || a.set - b.set);
}

/** Whether the best of `rows` is alone at the top. */
export const hasWinner = ([first, second]) => Boolean(first?.met) && (!second?.met || first.points / first.met > second.points / second.met);
