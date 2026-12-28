/**
 * What a combo brings to a picture whichever way it was kept (its words, its LoRAs with their strengths, the main model it is
 * for or was tried on). One of a character, a style or a scene (`about` in its file, the Characters page's cards) goes into one
 * picture with the others: put together as one combo, with what may not go well said before. Also a prompt cut into its pieces,
 * and the words a combo's own pictures are found by. No DOM.
 */

import { NONE, STRUCTURED, fixedNodes, slashes } from './combo_slots.js';
import { joinWords } from './prompt_composition.js';
import { promptTagsOf, tagWeight } from './prompt_tags.js';
import { nodeLoras } from './recipe_loras.js';

/** What a card of the Characters page can be of, in the order it shows them; any other combo is one of the Combos page. */
export const PARTS = ['character', 'style', 'scene'];

export const MAIN_FOLDERS = ['checkpoints', 'diffusion_models', 'unet'];
const TERMS = 24; // words a card's pictures are looked up by

const pathOf = model => [String(model?.subfolder || '').replace(/^[/\\]+|[/\\]+$/g, ''), model?.filename].filter(Boolean).join('/');
const number = value => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** A model of `folder` as the combos keep one, from its path. */
export function modelAt(folder, value) {
    const path = slashes(value);
    const cut = path.lastIndexOf('/');
    return { type: folder, subfolder: cut < 0 ? '' : path.slice(0, cut), filename: path.slice(cut + 1) };
}

/** A structure's LoRA in `slot` as its node loads it: { path, strength, clip }, null when it is switched off there. */
function loraIn(node, slot, value) {
    if (node?.mode === 2 || node?.mode === 4) return null;
    if (slot.field) {
        const row = node?.rows?.[Number(slot.widget.slice(5)) - 1];
        return row?.on === false ? null : { path: slashes(value), strength: number(row?.strength), clip: number(row?.strengthTwo) };
    }
    const type = node?.type || '';
    const widgets = (node?.widgets || []).map(([name, saved]) => ({ name, value: name === slot.widget ? value : saved }));
    const read = nodeLoras({ type, widgets }, type).find(lora => slashes(lora.name) === slashes(value));
    return { path: slashes(value), strength: number(read?.strength_model), clip: /ModelOnly/.test(type) ? 0 : number(read?.strength_clip) };
}

/** The boxes of a node group its positive prompt is in: those that say so, else the only one there is. */
export function wordSlots(structure, values) {
    const texts = (structure?.slots || []).filter(slot => slot.kind === 'text' && !NONE.test(String(values[slot.id] ?? '')));
    const positive = texts.filter(slot => slot.role === 'positive');
    const plain = texts.filter(slot => !slot.role);
    return positive.length ? positive : plain.length === 1 ? plain : [];
}

/**
 * What combo `data` brings to a picture: { main (a model as the combos keep one, or null), loras: [{ path, strength, clip }]
 * (null: as the node starts, the clip as strong as the model), words, negative, more (whether it holds nodes besides these) }.
 */
export function partsOf(data = {}) {
    if (data.kind !== STRUCTURED) {
        return { main: data.mainModel || null, loras: (data.loras || []).map(lora => ({ path: pathOf(lora), strength: number(lora.strength), clip: number(lora.clip) })),
            words: String(data.promptEn || '').trim(), negative: String(data.promptNegative || '').trim(), more: false };
    }
    const { structure = {}, values = {} } = data;
    const nodes = new Map((structure.nodes || []).map(node => [node.key, node]));
    const slots = (structure.slots || []).filter(slot => !NONE.test(String(values[slot.id] ?? '')));
    const main = slots.find(slot => slot.kind === 'model' && MAIN_FOLDERS.includes(slot.folder));
    const texts = found => found.map(slot => String(values[slot.id]).trim());
    return {
        main: main ? modelAt(main.folder, values[main.id]) : null,
        loras: slots.filter(slot => slot.kind === 'model' && slot.folder === 'loras').map(slot => loraIn(nodes.get(slot.node), slot, values[slot.id])).filter(Boolean),
        words: joinWords([...texts(wordSlots(structure, values)), data.traits]), // `traits`: added on the Characters page (cast_cards.js)
        negative: joinWords(texts(slots.filter(slot => slot.kind === 'text' && slot.role === 'negative'))),
        more: fixedNodes(structure).length > 0,
    };
}

/** The models combo `data` brings, [[folder, path]], its main one first. */
export function modelRefs(data) {
    const { main, loras } = partsOf(data);
    return [...(main ? [[main.type, pathOf(main)]] : []), ...loras.map(lora => ['loras', lora.path])];
}

/** The words of `cards` ([{ about, data }], at most one of a kind) in the order they go in: who it is, `extra` (a text or several), where, how it is drawn. */
export function wordsOf(cards, extra = '') {
    const words = kind => cards.filter(card => card.about === kind).map(({ data }) => partsOf(data).words);
    return [...words('character'), ...[].concat(extra), ...words('scene'), ...words('style')].map(text => text.trim()).filter(Boolean);
}

/**
 * `cards` as one combo: the main model is the style's, else the character's, else the scene's; a LoRA two of them have goes in once.
 * What is `about` nothing of PARTS (an outfit or a pose with LoRAs of its own) brings only those.
 */
export function putTogether(cards, extra = '') {
    const inOrder = kinds => kinds.flatMap(kind => cards.filter(card => card.about === kind)).map(({ data }) => partsOf(data));
    const byStyle = inOrder(['style', 'character', 'scene']);
    const rest = cards.filter(card => !PARTS.includes(card.about)).map(({ data }) => partsOf(data));
    const loras = [...inOrder(PARTS), ...rest].flatMap(parts => parts.loras);
    return {
        mainModel: byStyle.map(parts => parts.main).find(Boolean) || null,
        loras: loras.filter((lora, at) => loras.findIndex(other => other.path === lora.path) === at)
            .map(({ path, strength, clip }) => ({ ...modelAt('loras', path), strength, clip })),
        loraNode: cards.map(({ data }) => data.loraNode).find(Boolean) || 'core',
        promptEn: joinWords(wordsOf(cards, extra)),
        promptNegative: byStyle.map(parts => parts.negative).find(Boolean) || '',
    };
}

/**
 * What to know before `cards` ([{ name, about, data }]) are drawn on a main model of `family`: [{ kind, name, base, count }].
 * 'lora': its LoRA is of another base; 'words': it was tried on another; 'missing': models this computer lacks; 'nodes': what
 * else it holds stays out. `find(folder, path)` gives AMB's entry of a model here, `familyOf(entry)` its family ('' when not known).
 */
export function clashes(cards, family, { find, familyOf }) {
    const told = [];
    for (const { name, data } of cards) {
        const { main, loras, more } = partsOf(data);
        const count = modelRefs(data).filter(([folder, path]) => !find(folder, path)).length;
        const other = entry => (entry && family && ![family, ''].includes(familyOf(entry)) ? familyOf(entry) : '');
        const lora = loras.map(({ path }) => other(find('loras', path))).find(Boolean);
        const tried = main && other(find(main.type, pathOf(main)));
        if (count) told.push({ kind: 'missing', name, count });
        if (lora) told.push({ kind: 'lora', name, base: lora });
        else if (tried) told.push({ kind: 'words', name, base: tried });
        if (more && cards.length > 1) told.push({ kind: 'nodes', name });
    }
    return told;
}

/** `prompt` in the pieces it is written in, { pieces, sentences }: tags, or whole sentences for a model that reads them. */
export function piecesOf(prompt) {
    const tags = promptTagsOf(prompt);
    const sentences = /[。！？]/.test(prompt) || tags.some(tag => tag.split(/\s+/).length > 7);
    if (!sentences) return { pieces: tags, sentences };
    return { pieces: String(prompt).split(/(?<=[.!?])\s+|(?<=[。！？])\s*|\n+/).map(piece => piece.trim()).filter(Boolean), sentences };
}

/** The words every picture made with combo `data` carries: its prompt's pieces and its LoRAs, else its main model. */
export function pictureTerms(data) {
    const { main, loras, words } = partsOf(data);
    const stem = path => path.split('/').pop().replace(/\.[^.]+$/, '');
    const terms = [...piecesOf(words).pieces.map(piece => tagWeight(piece).core), ...loras.map(lora => stem(lora.path))];
    return (terms.length || !main ? terms : [stem(pathOf(main))]).filter(Boolean).slice(0, TERMS);
}
