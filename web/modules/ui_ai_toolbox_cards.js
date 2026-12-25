/**
 * The materials picker's cards (ui_ai_toolbox.js). A card is one model, way, combo, workflow, prompt, node type
 * or whole custom node pack: a press takes it along (on the message being written), another puts it back, and the
 * mark in its corner says which. Its foot has 详情 (the right column shows it in full, ui_ai_toolbox_detail.js) and
 * the star that keeps it among the favourites. A node shows itself in miniature (its sockets in ComfyUI's colours,
 * outputs on the right, how many settings) under its source's badge; combos, workflows and models show their
 * cover (a workflow without one the picture the Workflows page gives it, a model its type's,
 * ui_ai_toolbox_icons.js), a prompt or a way its words. What the task already has says "Given" and, where the
 * picker lists those, can be taken back. Models go by AMB's names; one with several versions is one card, whose
 * version opens the list to show another (ctx.showVersion); a version its name already ends with is not said
 * twice. A model's card has a lock while AIs get a code word for its name (ui_ai_model_lock.js).
 */

import { mountCover } from './ui_model_cover.js';
import { translate as t } from './locales.js';
import { showsFileNames } from './model_names.js';
import { outputThumbnail } from './ui_kept_toast.js';
import { defaultRecipeCover, recipeAssetUrl } from './ui_recipe_media.js';
import { icon } from './ui_ai_icons.js';
import { nameBadge } from './ui_ai_model_lock.js';
import { paintModelName } from './ui_model_name_switch.js';
import { socketColor, sourceBadge, standInCover } from './ui_ai_toolbox_icons.js';
import { el } from './ui_dom.js';
import { versionLabel } from './ui_model_versions.js';
import { typeLabel } from './ui_model_types.js';
import { openPopupMenu } from './ui_popup_menu.js';

const SOCKETS_SHOWN = 4;
/** The icon of a kind of thing (ui_ai_icons.js): a pack shows as nodes do, a way as the ways view does. */
export const kindIcon = kind => ({ packs: 'nodes', ways: 'blocks' }[kind] || kind);
/** What a thing is called: a model by AMB's name without its version, by its file while file names show. */
export const itemName = item => (item.kind === 'models' && showsFileNames() ? item.file : item.short || item.title);

/** A button of the picker: `children` are nodes, or words that become spans. */
export function tbButton(className, children, onClick, title) {
    const node = el('button', className);
    node.type = 'button';
    node.append(...[].concat(children).map(child => (typeof child === 'string' ? el('span', '', child) : child)));
    node.onclick = onClick;
    if (title) node.title = title;
    return node;
}

/** The picture of a combo, workflow or model: its cover, a kept output image, or nothing. */
function coverUrl(item) {
    if (item.kind === 'workflows') {
        if (item.cover_asset) return recipeAssetUrl(item.filename, item.cover_asset);
        if (item.thumbnail) return item.thumbnail;
        return item.image?.filename ? outputThumbnail(item.image) : defaultRecipeCover(item.filename);
    }
    if (item.cover) return item.cover;
    return item.image?.filename ? outputThumbnail(item.image) : '';
}

export function mountItemCover(box, item, options) {
    const url = coverUrl(item);
    mountCover(box, url, { ...options, imageUrl: item.kind === 'workflows' || !item.cover ? url : undefined });
}

export function picture(item, className, hoverTarget) {
    const box = el('div', className);
    mountItemCover(box, item, { hoverTarget, fallback: () => box.replaceChildren(standInCover(item.kind, item.group || item.type)) });
    return box;
}

/** The main model of a combo or workflow, by AMB's name; null when it has none. */
export function modelLine(item, className) {
    const file = [].concat(item.kind === 'combos' ? item.model : item.kind === 'workflows' ? item.base : '')[0];
    return file ? paintModelName(el('div', className, file.split(/[\\/]/).pop().replace(/\.(safetensors|gguf|sft|ckpt|pth?)$/i, '')), file) : null;
}

export function socketRow(socket, side) {
    const row = el('div', `anomalous-tb-socket is-${side}`);
    const dot = el('span', 'anomalous-tb-dot');
    dot.style.setProperty('--tb-dot', socketColor(socket.type));
    row.title = `${socket.name} · ${socket.type}`;
    row.append(dot, el('span', 'anomalous-tb-socket-name', socket.name));
    return row;
}

/** A node in miniature: title bar, inputs left, outputs right, its settings counted. */
function nodePreview(item) {
    const box = el('div', 'anomalous-tb-node');
    const head = el('div', 'anomalous-tb-node-head');
    head.append(sourceBadge(item.source, 18), el('span', 'anomalous-tb-node-title', item.title));
    const body = el('div', 'anomalous-tb-node-body');
    const left = el('div', 'anomalous-tb-node-col');
    const right = el('div', 'anomalous-tb-node-col is-out');
    left.append(...item.inputs.slice(0, SOCKETS_SHOWN).map(socket => socketRow(socket, 'in')));
    if (item.inputs.length > SOCKETS_SHOWN) left.append(el('span', 'anomalous-tb-socket-more', `+${item.inputs.length - SOCKETS_SHOWN}`));
    right.append(...item.outputs.slice(0, SOCKETS_SHOWN).map(socket => socketRow(socket, 'out')));
    if (item.outputs.length > SOCKETS_SHOWN) right.append(el('span', 'anomalous-tb-socket-more', `+${item.outputs.length - SOCKETS_SHOWN}`));
    body.append(left, right);
    box.append(head, body);
    if (item.page) {
        box.append(el('div', 'anomalous-tb-node-foot', t('aiTbPageTool')));
    } else if (item.settings.length) {
        const foot = el('div', 'anomalous-tb-node-foot');
        foot.append(icon('gear', 12), el('span', '', t('aiTbSettings', { count: item.settings.length })));
        box.append(foot);
    }
    return box;
}

/** What a thing is, in a few quiet words. */
export function tags(item) {
    const row = el('div', 'anomalous-tb-tags');
    const add = (text, kind = '') => row.append(el('span', `anomalous-tb-tag${kind ? ` is-${kind}` : ''}`, text));
    if (item.kind === 'nodes') {
        if (item.paid) add(t('aiTbPaid'), 'warn');
        if (item.page) add(t('aiTbPageShort'));
        if (item.deprecated) add(t('aiTbDeprecated'));
        if (item.category) add(item.category.split('/').pop());
    } else if (item.kind === 'combos') {
        if (item.loras?.length) add(t('aiTbLoras', { count: item.loras.length }));
        if (item.base) add(item.base);
    } else if (item.kind === 'workflows') {
        if (item.partial) add(t('aiTbPartial'));
        for (const tag of (item.tags || []).slice(0, 3)) add(tag);
        if (item.nodes) add(t('aiTbNodeCount', { count: item.nodes }));
    } else if (item.kind === 'prompts') {
        add(t(`aiTbPromptFrom_${item.source}`));
    } else if (item.kind === 'models') {
        add(typeLabel({ type: item.group || item.type }));
        if (item.base) add(item.base);
    } else if (item.kind === 'ways') {
        if (item.job) add(t(`aiBlocksJob_${item.job}`));
    } else if (item.kind === 'packs') {
        add(t('aiTbPackCount', { count: item.count }));
    }
    return row;
}

/** "Given" on a thing the task already has (ctx.given). */
export function givenBadge(ctx, item) {
    const badge = el('span', 'anomalous-tb-given-badge', t('aiTbGiven'));
    badge.hidden = !ctx.given(item);
    return badge;
}

/** Takes a thing the task has back from it: on its card where the picker lists those (ctx.showTakeBack), always in its detail. */
export function takeBackButton(ctx, item, detailView = false) {
    const btn = tbButton(`anomalous-tb-take-back${detailView ? ' is-detail' : ''}`, t('aiTbTakeBack'), (event) => {
        event.stopPropagation();
        void ctx.takeBack(item);
    });
    btn.hidden = !(ctx.given(item) && (detailView || ctx.showTakeBack));
    return btn;
}

/** A model's version where its name does not end with it already: "Lantern Glow - v1" needs no "v1" under it. */
export function versionWord(item) {
    const version = String(item.metadata?.version_name || '').trim();
    return itemName(item).trim().toLowerCase().endsWith(version.toLowerCase()) ? '' : version;
}

/** A model's version: a word, or with several a button listing them; nothing for a model not found on Civitai. */
function versionMark(item, ctx) {
    if (!(item.versions?.length > 1)) return versionWord(item) ? el('span', 'anomalous-tb-version', versionWord(item)) : null;
    const mark = el('button', 'anomalous-tb-version is-several');
    mark.type = 'button';
    mark.title = t('aiTbVersions', { count: item.versions.length });
    mark.append(el('span', 'anomalous-tb-version-name', versionLabel(item)), el('span', 'anomalous-tb-version-count', String(item.versions.length)), icon('chevronDown', 12));
    mark.onclick = (event) => {
        event.stopPropagation();
        openPopupMenu(mark, item.versions.map(version => ({ label: versionLabel(version), checked: version === item, run: () => ctx.showVersion(item, version) })));
    };
    return mark;
}

function paintStar(star, item, ctx) {
    const on = ctx.favorite(item);
    star.classList.toggle('is-on', on);
    star.title = t(on ? 'aiToolboxUnfavorite' : 'aiToolboxFavorite');
    star.setAttribute('aria-label', star.title);
    star.setAttribute('aria-pressed', String(on));
    star.replaceChildren(icon(on ? 'starOn' : 'star', 15));
}

/** The words of a prompt or a way on its card. */
const wordsOf = item => (item.kind === 'ways' ? item.about : item.kind === 'prompts' ? item.positive || item.negative : '') || '';

/**
 * One card. `ctx`: { picked(item), toggle(item), given(item), favorite(item), star(item), openDetail(item), isFocus(item),
 * inPack(item), showTakeBack, takeBack(item), showVersion(item, version), task() }.
 */
export function card(item, ctx) {
    const node = el('div', `anomalous-tb-card is-${item.kind}${ctx.isFocus(item) ? ' is-focus' : ''}`);
    node.tabIndex = 0;
    node.setAttribute('role', 'button');
    node.dataset.key = `${item.kind}|${item.id}`;
    if (item.kind === 'nodes') node.append(nodePreview(item));
    else if (['models', 'combos', 'workflows'].includes(item.kind)) node.append(picture(item, 'anomalous-tb-cover', node));
    const body = el('div', 'anomalous-tb-card-body');
    if (item.kind !== 'nodes') {
        const title = el('div', 'anomalous-tb-card-title', itemName(item));
        title.title = item.kind === 'models' ? `${item.title}\n${item.file}` : item.title;
        if (item.kind === 'packs') title.prepend(sourceBadge(item.source, 22));
        body.append(title);
    }
    const version = item.kind === 'models' ? versionMark(item, ctx) : null;
    const under = item.kind === 'nodes' && item.sub ? el('div', 'anomalous-tb-card-sub', item.sub) : modelLine(item, 'anomalous-tb-card-sub');
    if (version) body.append(version);
    if (under) body.append(under);
    if (wordsOf(item)) body.append(el('p', 'anomalous-tb-card-words', wordsOf(item)));
    const star = tbButton('anomalous-tb-star', [], (event) => {
        event.stopPropagation();
        void ctx.star(item);
    });
    const more = tbButton('anomalous-tb-open', t('aiTbDetail'), (event) => {
        event.stopPropagation();
        ctx.openDetail(item);
    });
    const meta = tags(item);
    meta.prepend(givenBadge(ctx, item));
    const foot = el('div', 'anomalous-tb-card-foot');
    foot.append(meta, more, star);
    body.append(takeBackButton(ctx, item), foot);
    const mark = el('span', 'anomalous-tb-check');
    mark.setAttribute('aria-hidden', 'true');
    mark.append(icon('check', 14));
    node.append(body, mark);
    if (item.kind === 'models') node.append(nameBadge(item, ctx));
    node.onclick = () => ctx.toggle(item);
    node.onkeydown = (event) => {
        if (event.target === node && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            ctx.toggle(item);
        }
    };
    refreshCard(node, item, ctx);
    return node;
}

/** Brings a drawn card up to what is taken along, given and liked now, without drawing the grid again. */
export function refreshCard(node, item, ctx) {
    const on = ctx.picked(item);
    const isGiven = ctx.given(item);
    node.classList.toggle('is-picked', on);
    node.classList.toggle('is-given', isGiven);
    node.classList.toggle('is-in-pack', Boolean(ctx.inPack(item))); // its whole pack is taken along
    node.setAttribute('aria-pressed', String(on));
    node.querySelector('.anomalous-tb-given-badge').hidden = !isGiven;
    node.querySelector('.anomalous-tb-take-back').hidden = !(isGiven && ctx.showTakeBack);
    paintStar(node.querySelector('.anomalous-tb-star'), item, ctx);
}
