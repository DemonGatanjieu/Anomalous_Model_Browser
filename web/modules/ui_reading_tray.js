/**
 * The parts tray of the reading view's assembly table (ui_reading_edit.js), beside the paper: what the
 * workflow itself offers (reading_compose.js trayParts), in five plain groups: its models (cover, AMB
 * name), its steps (one per stage, + a step of one's own), its key values by stage (the values that
 * change on every run, a seed, hidden until 显示全部), its pictures and a text block, as tabs with
 * how many each holds over the parts of the one chosen (a tray of them all stacked would need a
 * scrollbar of its own beside the page's). A part on the paper already reads 已放, faint. A click puts
 * a part where it fits best; a drag puts it where it is let go (ui_reading_drag.js).
 */

import { translate as t } from './locales.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { shownValue } from './reading_view.js';
import { trayParts } from './reading_compose.js';
import { shortName } from './recipe_flow.js';
import { paintModelName } from './ui_model_name_switch.js';
import { outputThumbnailUrl } from './ui_recipe_gallery.js';
import { modelReference, paintCover } from './ui_reading_model_card.js';
import { makeDraggable, wasDrag } from './ui_reading_drag.js';

const GROUPS = ['models', 'steps', 'params', 'pictures', 'text'];

/** One part: a button that a click puts on the paper and a press drags there; `label` (text, or a function read then) goes under the pointer. */
function partButton(parent, part, kit, label, className) {
    const item = button(parent, '', `anomalous-rv-part ${className}${part.placed ? ' is-placed' : ''}`);
    item.dataset.ambRvPart = part.key || part.kind;
    item.title = part.placed ? t('readingTrayPlacedHint') : t('readingTrayHint');
    item.onclick = () => { if (!wasDrag(item)) kit.add(part); };
    makeDraggable(item, kit.table, () => ({ kind: part.kind, item: part.item }), typeof label === 'function' ? label : () => label);
    return item;
}

function placedTag(item, part) {
    if (part.placed) appendText(item, 'span', t('readingTrayPlaced'), 'anomalous-rv-part-placed');
}

function modelParts(list, parts, kit) {
    for (const part of parts) {
        // the name as painted (AMB's, or the file's while "Show file names" is on) goes under the pointer
        const item = partButton(list, part, kit, () => item.querySelector('.anomalous-rv-part-name')?.textContent || shortName(part.item.value), 'is-model');
        paintCover(appendText(item, 'span', '', 'anomalous-rv-part-cover'), kit.ctx, part.item, modelReference(kit.ctx, part.item));
        const body = appendText(item, 'span', '', 'anomalous-rv-part-body');
        paintModelName(appendText(body, 'span', shortName(part.item.value), 'anomalous-rv-part-name'), part.item.value);
        appendText(body, 'span', part.modelKind === 'lora' ? 'LoRA' : t(part.modelKind === 'control' ? 'readingKindControl' : 'readingKindModel'), 'anomalous-rv-part-note');
        placedTag(item, part);
    }
}

function stepParts(list, parts, kit) {
    for (const part of parts) {
        const item = partButton(list, part, kit, part.label, 'is-step');
        const body = appendText(item, 'span', '', 'anomalous-rv-part-body');
        appendText(body, 'span', part.label, 'anomalous-rv-part-name');
        if (part.item.text) appendText(body, 'span', part.item.text, 'anomalous-rv-part-note');
        placedTag(item, part);
    }
    const own = { kind: 'step', item: { title: '', text: '', stage: '' }, key: '', placed: false };
    partButton(list, own, kit, t('readingTrayOwnStep'), 'is-step is-new').textContent = `+ ${t('readingTrayOwnStep')}`;
}

function paramParts(section, tray, kit) {
    for (const group of tray.params) {
        appendText(section, 'span', group.label, 'anomalous-rv-tray-sub');
        const list = appendText(section, 'div', '', 'anomalous-rv-tray-chips');
        for (const part of group.parts) {
            const item = partButton(list, part, kit, part.label, 'is-param');
            appendText(item, 'span', part.short, 'anomalous-rv-part-name');
            appendText(item, 'span', shownValue(part.value), 'anomalous-rv-part-value');
        }
    }
    if (!tray.params.length) appendText(section, 'p', t('readingTrayNoParams'), 'anomalous-rv-tray-empty');
    if (!tray.hiddenParams && !kit.ctx.reading.trayAll) return;
    const toggle = button(section, kit.ctx.reading.trayAll ? t('readingTrayFewer') : t('readingTrayAll', { count: tray.hiddenParams }), 'anomalous-rv-tray-toggle');
    toggle.setAttribute('aria-pressed', String(Boolean(kit.ctx.reading.trayAll)));
    toggle.onclick = () => {
        kit.ctx.reading.trayAll = !kit.ctx.reading.trayAll;
        kit.redraw();
    };
}

function pictureParts(section, parts, kit) {
    if (!parts.length) {
        appendText(section, 'p', t(kit.ctx.gallery.status === 'loading' ? 'recipeGalleryLoading' : 'readingNoPictures'), 'anomalous-rv-tray-empty');
        return;
    }
    const grid = appendText(section, 'div', '', 'anomalous-rv-tray-pictures');
    parts.forEach((part, at) => {
        const item = partButton(grid, part, kit, t('readingPictureN', { n: at + 1 }), 'is-picture');
        item.setAttribute('aria-label', part.item.filename);
        const image = document.createElement('img');
        image.src = outputThumbnailUrl(part.item);
        image.alt = '';
        image.loading = 'lazy';
        image.draggable = false;
        item.append(image);
        placedTag(item, part);
    });
}

/**
 * Draws the tray into `aside`. `kit`: { ctx, flow, view, table (the drag table), add(part), redraw() }.
 * The tab chosen is ctx.reading.trayTab (models at first).
 */
export function renderTray(aside, kit) {
    const { ctx } = kit;
    const tray = trayParts({
        flow: kit.flow, view: kit.view, references: ctx.references, images: ctx.gallery.images,
        sourceImage: ctx.recipe.source_image, all: Boolean(ctx.reading.trayAll),
    });
    const counts = { models: tray.models.length, steps: tray.steps.length, params: tray.params.reduce((sum, group) => sum + group.parts.length, 0), pictures: tray.pictures.length, text: 0 };
    const shown = GROUPS.includes(ctx.reading.trayTab) ? ctx.reading.trayTab : 'models';
    const tabs = appendText(aside, 'div', '', 'anomalous-rv-tray-tabs');
    tabs.setAttribute('role', 'tablist');
    for (const group of GROUPS) {
        const tab = button(tabs, t(`readingTray_${group}`), `anomalous-rv-tray-tab${group === shown ? ' is-active' : ''}`);
        if (counts[group]) appendText(tab, 'span', ` ${counts[group]}`, 'anomalous-rv-tray-count');
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(group === shown));
        tab.onclick = () => {
            ctx.reading.trayTab = group;
            kit.redraw();
        };
    }
    const section = appendText(aside, 'section', '', `anomalous-rv-tray-group is-${shown}`);
    section.setAttribute('role', 'tabpanel');
    section.setAttribute('aria-label', t(`readingTray_${shown}`));
    if (shown === 'models') {
        if (tray.models.length) modelParts(appendText(section, 'div', '', 'anomalous-rv-tray-list'), tray.models, kit);
        else appendText(section, 'p', t('readingTrayNoModels'), 'anomalous-rv-tray-empty');
    } else if (shown === 'steps') stepParts(appendText(section, 'div', '', 'anomalous-rv-tray-list'), tray.steps, kit);
    else if (shown === 'params') paramParts(section, tray, kit);
    else if (shown === 'pictures') pictureParts(section, tray.pictures, kit);
    else {
        const idea = { kind: 'idea', item: null, key: '', placed: false };
        partButton(appendText(section, 'div', '', 'anomalous-rv-tray-list'), idea, kit, t('readingTrayIdea'), 'is-idea is-new').textContent = `+ ${t('readingTrayIdea')}`;
    }
}
