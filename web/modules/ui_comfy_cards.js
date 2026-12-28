/**
 * ComfyUI's own workflows among AMB's cards on the Workflows page: cards of the same make marked ComfyUI, each with the
 * newest picture made with its values or a sketch of its nodes, since a name like "Unsaved Workflow (3)" says little. A
 * press shows its details straight from the file (comfy_card.js), the foot opens the very file. One AMB has a card of,
 * of the same name and with the values the card has or had before AMB changed it, is listed once under 全部, and under
 * ComfyUI it opens that card's details. And the switch over the list, 全部 / AMB / ComfyUI, there once ComfyUI has any.
 */

import { translate as t } from './locales.js';
import { assetCardFoot } from './asset_card_foot.js';
import { cardName, keepAsCard, readComfyPage } from './comfy_card.js';
import { jsonOrNull } from './http_json.js';
import { modelFileStem } from './model_picker.js';
import { handWorkflowToAi } from './ui_ai_handoff.js';
import { openFromComfy } from './ui_comfy_workflows.js';
import { anomalousAlert } from './ui_dialog.js';
import { button, el } from './ui_dom.js';
import { paintModelName } from './ui_model_name_switch.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { recipeCoverUrl } from './ui_recipe_cards.js';
import { changeRecipeCover, ownPictures } from './ui_recipe_cover.js';
import { showRecipeDetail } from './ui_recipe_detail.js';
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

/** A workflow's name to compare: without the number of a copy (as api/comfy_workflows.py _bare). */
const bare = name => cardName(name).replace(/\s*\(\d+\)$/, '').toLowerCase();
const sameKey = (name, signature) => `${bare(name)}\n${signature}`;

/** AMB's cards by the workflows of ComfyUI's they are: those with its values now before those that had them (`earlier_signatures`), newer before older. */
function cardsByFile(records) {
    const cards = new Map();
    const note = (card, signature) => { if (signature && !cards.has(sameKey(card.data.name, signature))) cards.set(sameKey(card.data.name, signature), card); };
    for (const card of records) note(card, card.data?.parameter_signature?.value);
    for (const card of records) card.data?.earlier_signatures?.forEach(signature => note(card, signature));
    return cards;
}

/** ComfyUI's workflows that go with the page's search, [{ row, card: AMB's of the same, if any }]; tags and 功能模块 are AMB's own. */
function found(owner) {
    if (owner.recipeSelectedTags?.size || owner.recipeScopeFilter === 'partial') return [];
    const terms = String(owner.recipeSearchQuery || '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const cards = cardsByFile(owner.recipeRecords || []);
    return (owner.comfyFlows || []).filter((row) => {
        const text = `${row.path} ${row.model || ''}`.toLocaleLowerCase();
        return terms.every(term => text.includes(term));
    }).map(row => ({ row, card: row.signature && cards.get(sameKey(row.name, row.signature)) }));
}

/** What the switch leaves of the page as it is searched now, `cards` AMB's: { place, cards, flows: ComfyUI's, twins: AMB's card → ComfyUI's row of the same }; the switch says how many each has. */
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
    const twins = new Map(flows.filter(({ card }) => card).map(({ row, card }) => [card, row]));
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
 * on ComfyUI's; and, when it is ComfyUI's `row` too, the sketch of its nodes, or its settings when they are inside a subgraph.
 */
export function fillCard(owner, box, recipe, row = null) {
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
    const meta = box.querySelector('.anomalous-wf-meta');
    if (!meta.textContent) meta.textContent = metaOf(row);
    const model = box.querySelector('.anomalous-wf-model');
    if (!model.textContent && row.model) paintModelName(model, row.model);
}

/** The cover of ComfyUI's `row`: { cover, paint }; `paint` puts there the picture known by now, if it is another. */
function coverOf(owner, { row, card }) {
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

export function comfyCard(owner, { row, card }, services) {
    const box = el('article', 'anomalous-wf-card is-comfy');
    const changed = card && card.data.parameter_signature?.value !== row.signature;
    box.title = row.path + (changed ? `\n${t('comfyFlowChanged', { open: t('recipeOpenCanvas') })}` : '');
    const { cover, paint } = coverOf(owner, { row, card });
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
    const foot = assetCardFoot({
        label: t('recipeOpenCanvas'), title: t('comfyFlowOpenTip'),
        onUse: use => run(use, 'comfyFlowOpenError', () => openFromComfy(owner, row.path)),
        menu: () => [
            { label: `✦ ${t('aiHand')}`, title: t('aiHandHint'), run: () => run(more, 'recipeSaveError', async () => { await kept(); await handWorkflowToAi(cardName(row.name)); }) },
            { label: t('recipeEdit'), run: () => run(more, 'recipeSaveError', async () => services.editRecipe(owner, await kept())) },
            { label: t('coverChange'), run: () => changeRecipeCover(owner, { name: row.name, fresh: !card, card: kept,
                own: card ? ownPictures({ filename: card.filename }) : readComfyPage(row.path, row.name).then(({ recipe }) => ownPictures({ fingerprint: recipe.node_signature })) }) },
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
        const result = await showRecipeDetail(owner, card ? { recipe: bundle.data, filename: card.filename, history: bundle.history } : await readComfyPage(row.path, row.name));
        if (result?.mode === 'edit') await services.editRecipe(owner, result.filename);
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
