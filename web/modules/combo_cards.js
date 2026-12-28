/**
 * Combos as cards of what one draws: a character, a style, a scene, or something else (the user files each, `about` in its
 * file; one never filed says nothing). What a card brings to a picture whichever way it was kept (its words, its LoRAs with
 * their strengths, the main model it is for or was tried on), several of them put together into one, a prompt cut into the
 * pieces to pick a card's words from, and the words its own pictures are found by. No DOM.
 */

import { NONE, STRUCTURED, fixedNodes, slashes } from './combo_slots.js';
import { isQualityTag, joinWords } from './prompt_composition.js';
import { promptTagsOf, tagWeight } from './prompt_tags.js';
import { nodeLoras } from './recipe_loras.js';

/** What a card can be of, in the order the page shows them; those that go into one picture together are PARTS. */
export const PARTS = ['character', 'style', 'scene'];
export const ABOUTS = [...PARTS, 'other'];
export const aboutOf = data => (ABOUTS.includes(data?.about) ? data.about : '');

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
    const texts = role => slots.filter(slot => slot.kind === 'text' && (slot.role || '') === role).map(slot => String(values[slot.id]).trim());
    const plain = texts('');
    return {
        main: main ? modelAt(main.folder, values[main.id]) : null,
        loras: slots.filter(slot => slot.kind === 'model' && slot.folder === 'loras').map(slot => loraIn(nodes.get(slot.node), slot, values[slot.id])).filter(Boolean),
        words: joinWords(texts('positive').length ? texts('positive') : plain.length === 1 ? plain : []),
        negative: joinWords(texts('negative')),
        more: fixedNodes(structure).length > 0,
    };
}

/** The words of `cards` ([{ about, data }], at most one of a kind) in the order they go in: who it is, `extra`, where, how it is drawn. */
export function wordsOf(cards, extra = '') {
    const words = kind => cards.filter(card => card.about === kind).map(({ data }) => partsOf(data).words);
    return [...words('character'), extra, ...words('scene'), ...words('style')].map(text => text.trim()).filter(Boolean);
}

/** `cards` as one combo: the main model is the style's, else the character's, else the scene's; a LoRA two of them have goes in once. */
export function putTogether(cards, extra = '') {
    const inOrder = kinds => kinds.flatMap(kind => cards.filter(card => card.about === kind)).map(({ data }) => partsOf(data));
    const byStyle = inOrder(['style', 'character', 'scene']);
    const loras = inOrder(PARTS).flatMap(parts => parts.loras);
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
        const models = [...(main ? [[main.type, pathOf(main)]] : []), ...loras.map(lora => ['loras', lora.path])];
        const count = models.filter(([folder, path]) => !find(folder, path)).length;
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

// What a tag is surely about; anything else is left for the user to say.
const ABOUT_WORDS = {
    character: /\b(\d?(?:girls?|boys?)|solo|woman|man|hair|bangs|ponytail|twintails?|braids?|ahoge|eyes?|pupils|ears?|tail|horns?|wings?|halo|skin|freckles|mole|fangs?|dress|skirt|shirt|blouse|jacket|coat|hoodie|sweater|kimono|uniform|suit|shorts|pants|jeans|socks|thighhighs|stockings|pantyhose|shoes|boots|sandals|gloves|hat|cap|beret|hood|ribbon|bow|scarf|necktie|choker|necklace|earrings?|glasses|cape|apron|sleeves|collar|belt|armou?r)\b|[发髮眼耳裙衣帽靴鞋袜]/i,
    style: /\b(style|artist|by \w+|illustration|painting|painterly|watercolou?r|oil|sketch|lineart|line art|ink|cel shading|shading|flat colou?rs?|pastel|impasto|anime|manga|comic|monochrome|greyscale|grayscale|photo(?:realistic|graphy)?|realistic|3d|render|pixel art|retro|cinematic|film grain|bokeh)\b|^@|[画畫]风|画風|水彩|厚涂/i,
    scene: /\b(background|scenery|outdoors|indoors|landscape|cityscape|sky|clouds?|sun(?:set|rise|light)?|moon(?:light)?|stars?|starry|night|dusk|dawn|twilight|rain|snow|fog|mist|wind|street|road|alley|city|town|village|building|house|room|bedroom|classroom|kitchen|cafe|library|shop|station|train|bridge|window|door|stairs|forest|trees?|field|grass|garden|flowers|petals|mountains?|hill|river|lake|sea|ocean|beach|water|underwater|ruins|castle|temple|shrine|spring|summer|autumn|winter|neon lights?)\b|[街雨雪夜海山林屋窗]|背景/i,
};

/** Which card a piece of a prompt surely belongs on, '' when that is the user's to say. A quality word goes with the style. */
export function guessAbout(piece) {
    const { core } = tagWeight(piece);
    if (isQualityTag(core)) return 'style';
    const fits = PARTS.filter(kind => ABOUT_WORDS[kind].test(core));
    return fits.length === 1 ? fits[0] : '';
}

/** The words every picture made with combo `data` carries: its prompt's pieces and its LoRAs, else its main model. */
export function pictureTerms(data) {
    const { main, loras, words } = partsOf(data);
    const stem = path => path.split('/').pop().replace(/\.[^.]+$/, '');
    const terms = [...piecesOf(words).pieces.map(piece => tagWeight(piece).core), ...loras.map(lora => stem(lora.path))];
    return (terms.length || !main ? terms : [stem(pathOf(main))]).filter(Boolean).slice(0, TERMS);
}
