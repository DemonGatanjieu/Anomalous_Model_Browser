/**
 * ComfyUI's own workflows among AMB's cards on the Workflows page: cards of the same make marked ComfyUI, each with the
 * newest picture made with its values or a sketch of its nodes, since a name like "Unsaved Workflow (3)" says little. A
 * press shows its details straight from the file (comfy_card.js), the foot opens the very file. One AMB has a card of,
 * (comfy_twins.js) is listed once under 全部, as that card, which says when ComfyUI's was changed since; under ComfyUI it
 * opens that card's details, unless it was. And the switch over the list, 全部 / AMB / ComfyUI, there once ComfyUI has any.
 */

import { translate as t } from './locales.js';
import { assetCardFoot } from './asset_card_foot.js';
import { cardName, keepAsCard, readComfyPage } from './comfy_card.js';
import { readCard } from './save_back.js';
import { pairing } from './comfy_twins.js';
import { jsonOrNull } from './http_json.js';
import { modelFileStem } from './model_picker.js';
import { handWorkflowToAi } from './ui_ai_handoff.js';
import { openFromComfy } from './ui_comfy_workflows.js';
import { anomalousAlert } from './ui_dialog.js';
import { button, el } from './ui_dom.js';
import { paintModelName } from './ui_model_name_switch.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { recipeCoverUrl } from './ui_recipe_cards.js';
import { coverCorner, ownPictures } from './ui_recipe_cover.js';
import { showRecipeDetail } from './ui_recipe_detail.js';
import { editCard } from './ui_recipe_edit.js';
import { outputThumbnailUrl } from './ui_recipe_gallery.js';
import { appendRecipeCover } from './ui_recipe_media.js';

const SVG = 'http://www.w3.org/2000/svg';
const AT_ONCE = 60; // cards more for each press
const MAX_ASKED = 64; // api/parameters.py MAX_PICTURE_SIGNATURES
const PLACES = ['all', 'amb', 'comfy'];

/** The switch for the page's bar; painted by comfyPlaces. */
export function placeSwitch(owner) {
    const group = el('div', 'anomalous-wf-places');
    group.setAttribute('role', 'group');
    for (const place of PLACES) {
        const press = button('anomalous-wf-place', '', () => {
            owner.recipePlace = place;
            owner.renderRecipeList(owner.recipeRecords || []);
            owner.recipeListContainer.scrollTop = 0;
        });
        press.dataset.place = place;
        press.append(el('span'), el('small'));
        group.append(press);
    }
    owner.recipePlaces = group;
    return group;
}

/** ComfyUI's workflows that go with the page's search, [{ row, card: AMB's of the same, if any, state: how they are one }]; tags and 功能模块 are AMB's own. */
function found(owner) {
    if (owner.recipeSelectedTags?.size || owner.recipeScopeFilter === 'partial') return [];
    const terms = String(owner.recipeSearchQuery || '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const pair = pairing(owner.recipeRecords || []);
    return (owner.comfyFlows || []).filter((row) => {
        const text = `${row.path} ${row.model || ''}`.toLocaleLowerCase();
        return terms.every(term => text.includes(term));
    }).map(row => ({ row, ...pair(row) }));
}

/** What the switch leaves of the page as it is searched now, `cards` AMB's: { place, cards, flows: ComfyUI's, twins: AMB's card → { row: ComfyUI's of the same, apart: whether one was changed there } }; the switch says how many each has. */
export function comfyPlaces(owner, cards) {
    const flows = found(owner);
    const others = flows.filter(({ card }) => !cards.includes(card));
    const any = Boolean(owner.comfyFlows?.length);
    const place = any && owner.recipePlace || 'all';
    const group = owner.recipePlaces;
    group.hidden = !any;
    group.setAttribute('aria-label', t('workflowsPlaces'));
    const words = { all: [t('workflowsPlaceAll'), cards.length + others.length], amb: ['AMB', cards.length], comfy: ['ComfyUI', flows.length] };
    for (const press of group.children) {
        const [label, count] = words[press.dataset.place];
        press.children[0].textContent = label;
        press.children[1].textContent = count;
        press.setAttribute('aria-pressed', String(press.dataset.place === place));
    }
    const twins = new Map();
    for (const { row, card, state } of flows) {
        const known = card && twins.get(card);
        if (card) twins.set(card, { row: state !== 'apart' || !known ? row : known.row, apart: state === 'apart' || Boolean(known?.apart) });
    }
    return { place, cards: place === 'comfy' ? [] : cards, flows: place === 'amb' ? [] : place === 'all' ? others : flows, twins };
}

function sketchOf(sketch) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('anomalous-comfy-sketch');
    svg.setAttribute('viewBox', `0 0 ${sketch.size.map(side => Math.max(1, side)).join(' ')}`);
    for (const [x, y, width, height] of sketch.boxes) {
        const box = document.createElementNS(SVG, 'rect');
        for (const [name, value] of Object.entries({ x, y, width, height, rx: 1 })) box.setAttribute(name, value);
        svg.append(box);
    }
    return svg;
}

function metaOf(row) {
    const day = new Date(row.modified * 1000);
    const year = day.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' };
    return [
        row.folder,
        row.media === 'video' ? t('galleryFilterVideos') : '',
        row.steps ? t('workflowsSteps', { count: row.steps }) : '',
        row.loras ? `${row.loras} LoRA` : '',
        row.nodes ? t('comfyFlowNodes', { count: row.nodes }) : '',
        day.toLocaleDateString([], { ...year, month: 'numeric', day: 'numeric' }),
    ].filter(Boolean).join(' · ');
}

const pictureOf = (owner, signature) => owner.comfyPictures?.found[signature]?.newest || null;

/**
 * What AMB's card `box` of `recipe` does not say itself: a cover, for which stands the newest picture made with its values, as
 * on ComfyUI's; and, when it is ComfyUI's `row` too (comfyPlaces' twins), the sketch of its nodes, or its settings when they are
 * inside a subgraph, and that it was changed there since.
 */
export function fillCard(owner, box, recipe, { row = null, apart = false } = {}) {
    let cover = box.querySelector('.anomalous-recipe-thumbnail.is-default-placeholder');
    const put = (node) => { cover.replaceWith(node); cover = node; };
    if (cover) {
        if (row?.sketch) put(sketchOf(row.sketch));
        const signatures = box.pictureSignatures = [recipe.data?.parameter_signature?.value, row?.signature].filter(Boolean);
        let shown = '';
        box.paintCover = () => {
            const picture = signatures.map(signature => pictureOf(owner, signature)).find(Boolean);
            if (!picture || outputThumbnailUrl(picture) === shown) return;
            shown = outputThumbnailUrl(picture);
            const holder = el('div');
            appendRecipeCover(holder, shown, '');
            put(holder.firstChild);
        };
        box.paintCover();
    }
    if (!row) return;
    if (apart && !box.querySelector('.anomalous-wf-kind')) {
        const mark = el('span', 'anomalous-wf-kind is-apart', t('comfyTwinMark'));
        mark.title = t('comfyTwinMarkTip');
        box.querySelector('.anomalous-wf-cover').append(mark);
    }
    const meta = box.querySelector('.anomalous-wf-meta');
    if (!meta.textContent) meta.textContent = metaOf(row);
    const model = box.querySelector('.anomalous-wf-model');
    if (!model.textContent && row.model) paintModelName(model, row.model);
}

/** The cover of ComfyUI's `row`, `corner` in its corner: { cover, paint }; `paint` puts there the picture known by now, if it is another. */
function coverOf(owner, { row, card }, corner) {
    const cover = el('div', 'anomalous-wf-cover');
    let shown = null;
    const paint = () => {
        const picture = pictureOf(owner, row.signature);
        const url = (card && recipeCoverUrl(card)) || (picture ? outputThumbnailUrl(picture) : '');
        if (url === shown) return;
        shown = url;
        cover.replaceChildren(el('span', 'anomalous-wf-kind', 'ComfyUI'));
        if (url || !row.sketch) appendRecipeCover(cover, url, '', row.path);
        else cover.append(sketchOf(row.sketch));
        cover.append(corner);
    };
    paint();
    return { cover, paint };
}

/** `action` while `press` is held back, `failed` said when it goes wrong. */
async function run(press, failed, action) {
    if (press.disabled) return;
    press.disabled = true;
    try {
        await action();
    } catch (error) {
        console.error('[AMB] ComfyUI workflow:', error);
        await anomalousAlert(t(failed));
    } finally {
        press.disabled = false;
    }
}

export function comfyCard(owner, { row, card: twin, state }, services) {
    const box = el('article', 'anomalous-wf-card is-comfy');
    const card = state === 'apart' ? null : twin; // changed here since, it is no longer what the card's details show
    box.title = row.path + (state === 'before' ? `\n${t('comfyFlowChanged', { open: t('recipeOpenCanvas') })}` : '');
    const own = () => (card ? ownPictures({ filename: card.filename }) : readComfyPage(row.path, row.name).then(({ recipe }) => ownPictures({ fingerprint: recipe.node_signature })));
    const { cover, paint } = coverOf(owner, { row, card }, coverCorner(owner, { name: row.name, own, card: () => kept(), fresh: !card }));
    box.paintCover = paint;
    box.pictureSignatures = row.signature ? [row.signature] : [];
    const info = el('div', 'anomalous-wf-info');
    const meta = el('div', 'anomalous-wf-meta', metaOf(row));
    const model = el('span', 'anomalous-wf-model', row.model ? modelFileStem(row.model) : '');
    if (row.model) paintModelName(model, row.model);
    const extras = el('div', 'anomalous-wf-extras');
    extras.append(model);
    // what needs a card has one made first, unless there is one
    const kept = async () => {
        if (card) return card.filename;
        const filename = await keepAsCard((await readComfyPage(row.path, row.name)).recipe, pictureOf(owner, row.signature));
        await owner.refreshRecipes();
        showWorkbenchToast(t('comfyCardKept'));
        return filename;
    };
    // its name and cover, with a card only once they are saved
    const editLoose = async () => {
        const { recipe } = await readComfyPage(row.path, row.name);
        let filename = null; // Save pressed again after it failed goes on with the card made then
        await editCard(owner, { recipe, fresh: true, own: ownPictures({ fingerprint: recipe.node_signature }), card: async () => {
            filename ||= await kept();
            Object.assign(recipe, await readCard(filename));
            return filename;
        } });
    };
    const foot = assetCardFoot({
        label: t('recipeOpenCanvas'), title: t('comfyFlowOpenTip'),
        onUse: use => run(use, 'comfyFlowOpenError', () => openFromComfy(owner, row.path)),
        menu: () => [
            { label: `✦ ${t('aiHand')}`, title: t('aiHandHint'), run: () => run(more, 'recipeSaveError', async () => { await kept(); await handWorkflowToAi(cardName(row.name)); }) },
            { label: t('recipeEdit'), title: t('recipeEditTip'), run: () => run(more, 'comfyFlowReadError', async () => (card ? services.editRecipe(owner, card.filename) : editLoose())) },
            ...(card ? [] : [{ label: t('comfyFlowKeep'), title: t('comfyFlowKeepTip'), run: () => run(more, 'recipeSaveError', kept) }]),
        ],
    });
    const more = foot.querySelector('.anomalous-asset-more');
    info.append(el('h3', 'anomalous-wf-title', row.name), meta, extras, foot);
    box.append(cover, info);
    box.tabIndex = 0;
    box.onkeydown = (event) => {
        if (event.target !== box || !['Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        box.click();
    };
    box.onclick = () => run(box, 'comfyFlowReadError', async () => {
        const bundle = card && await services.fetchRecipeBundle(card.filename);
        await showRecipeDetail(owner, card ? { recipe: bundle.data, filename: card.filename, history: bundle.history } : await readComfyPage(row.path, row.name));
    });
    return box;
}

/** How many of ComfyUI's are shown now, and the press for more of `flows`; null when all are. */
export const comfyShown = owner => owner.comfyMore || AT_ONCE;
export function moreComfy(owner, flows) {
    const left = flows.length - comfyShown(owner);
    if (left <= 0) return null;
    return button('anomalous-comfy-more', t('comfyFlowsMore', { count: Math.min(left, AT_ONCE) }), () => {
        owner.comfyMore = comfyShown(owner) + AT_ONCE;
        owner.renderRecipeList(owner.recipeRecords || []);
    });
}

/** Looks up the newest picture made with the values of each card that shows one, once, and puts those found on the cards. */
export async function lookUpPictures(owner) {
    const known = owner.comfyPictures ||= { asked: new Set(), found: {} };
    const boxes = [...owner.recipeListContainer.children];
    const signatures = [...new Set(boxes.flatMap(box => box.pictureSignatures || []))].filter(value => !known.asked.has(value)).slice(0, MAX_ASKED);
    if (!signatures.length) return;
    signatures.forEach(value => known.asked.add(value));
    const answer = await jsonOrNull(`/anomalous/parameter_pictures?signatures=${signatures.join(',')}`);
    if (!Object.keys(answer?.pictures || {}).length) return;
    Object.assign(known.found, answer.pictures);
    for (const box of owner.recipeListContainer.children) box.paintCover?.();
}
