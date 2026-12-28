/**
 * The frame the views of a workflow's details share (阅读, 参数 and 版本): its pictures at the left, the view
 * at the right, so switching the view or the preset keeps one's place. The pictures are of the values shown:
 * for the workflow's own the ones its reading view keeps (with their captions), else the one it was saved
 * from, the newest made with them or its cover; for a preset the newest made with its values, or a line that
 * none was; for values changed on the page the picture tried with them (page_try.js) over the one made before; on 版本, where one tells the versions apart by them, the same for the workflow now. Under it the others made with these values, each ⇄ to compare. A workflow without any picture
 * has the view alone, and so have versions none of which made one.
 */

import { translate as t } from './locales.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { appendRecipeCover } from './ui_recipe_models.js';
import { outputImageUrl, pictureCard } from './ui_recipe_gallery.js';
import { newestPicture } from './ui_preset_cards.js';
import { focusTest } from './recipe_focus.js';
import { withoutPictures } from './ui_recipe_versions.js';
import { editsOf } from './page_edits.js';
import { tryOf } from './page_try.js';

const STRIP = 4; // the others in one row; a press shows them all
const same = (a, b) => a.filename === b.filename && (a.subfolder || '') === (b.subfolder || '');

const keptPictures = view => (view?.blocks || []).filter(block => block.type === 'pictures').flatMap(block => block.items)
    .map(item => ({ filename: item.filename, subfolder: item.subfolder, type: 'output', caption: item.caption }));

/** Only pictures made with the values shown may stand for them. */
const onlyMade = ctx => Boolean(ctx.shown) || ctx.view.kind === 'versions';

/** The picture tried with the values as they are changed now, and under it the one made before the change. */
function draftPictures(ctx, made) {
    const run = tryOf(ctx.filename, ctx.shown.filename);
    const tried = run?.state === 'done' && JSON.stringify(run.edits) === JSON.stringify(editsOf(ctx.filename, ctx.shown.filename)) ? run.images[0] : null;
    const newest = newestPicture(ctx, ctx.shown.saved);
    const before = made[0] || (newest && { ...newest, type: 'output' }) || (!ctx.shown.saved && outputImageUrl(ctx.recipe.source_image) && ctx.recipe.source_image);
    return [
        ...(tried ? [{ ...tried, type: tried.folder, caption: t(run.sameNoise ? 'pageTriedSameNoise' : 'pageTried') }] : []),
        ...(before ? [{ ...before, caption: t('pageBeforeChange') }] : []),
    ];
}

/** The pictures shown large for the values shown; `view`: the reading view on the page, or null. */
function leadPictures(ctx, view, made) {
    if (ctx.shown?.draft) return draftPictures(ctx, made);
    const newest = newestPicture(ctx, ctx.shown);
    const latest = made[0] || (newest && { ...newest, type: 'output' });
    if (onlyMade(ctx)) return latest ? [latest] : [];
    const kept = keptPictures(view);
    if (kept.length) return kept;
    const source = outputImageUrl(ctx.recipe.source_image) ? ctx.recipe.source_image : null;
    const lead = source || latest || ctx.gallery.images[0];
    return lead ? [lead] : [];
}

/** A picture ComfyUI showed and did not keep: only to look at. */
function shownOnly({ filename, subfolder, type }) {
    const card = document.createElement('div');
    card.className = 'anomalous-wfd-image';
    const image = document.createElement('img');
    image.src = `/view?${new URLSearchParams({ filename, subfolder, type })}`;
    image.alt = '';
    card.append(image);
    return card;
}

function leadPicture(side, ctx, image, options) {
    const figure = appendText(side, 'figure', '', 'anomalous-wfd-lead');
    const card = image.type === 'output' ? pictureCard(ctx.owner, options.images, image, { ...options, large: true }) : shownOnly(image);
    figure.append(card);
    card.querySelector('img').onerror = () => {
        const words = document.createElement('p');
        words.className = 'anomalous-wfd-lead-none';
        words.textContent = t('readingPictureMissing');
        card.replaceWith(words);
    };
    if (image.caption) appendText(figure, 'figcaption', image.caption, 'anomalous-rv-caption');
}

/** The pictures' column, or null when the workflow has none. */
function renderSide(ctx, view) {
    const { owner, recipe, parameterGallery, shown } = ctx;
    const versions = ctx.view.kind === 'versions';
    const ready = parameterGallery.status === 'ready';
    const made = ready ? parameterGallery.images : [];
    const leads = leadPictures(ctx, view, made);
    if (versions && !leads.length && withoutPictures(ctx)) return null;
    const side = document.createElement('aside');
    side.className = 'anomalous-wfd-side';
    const others = made.filter(image => !leads.some(lead => same(lead, image)));
    const options = {
        recipe, host: side, images: [...leads, ...others], focus: focusTest(recipe),
        compareOthers: shown ? [{ label: t(versions ? 'versionCompareNow' : 'compareWithDefault'), side: { workflow: recipe.workflow, label: t(versions ? 'versionNow' : 'workflowOwnValues') } }] : [],
    };
    for (const lead of leads) leadPicture(side, ctx, lead, options);
    if (!leads.length) {
        const place = appendText(side, 'div', '', 'anomalous-wfd-lead');
        const none = versions ? 'versionNoPicture' : 'presetNoPicture';
        if (onlyMade(ctx)) appendText(place, 'p', t(ready ? none : 'recipeGalleryLoading'), 'anomalous-wfd-lead-none');
        else if (!appendRecipeCover(place, owner, recipe)) return null;
    }
    if (others.length) {
        appendText(side, 'p', `${t('workflowSetPictures')} (${made.length})`, 'anomalous-wfd-muted');
        const strip = appendText(side, 'div', '', 'anomalous-wfd-strip');
        const more = others.length > STRIP && !ctx.allPictures;
        for (const image of others.slice(0, more ? STRIP - 1 : undefined)) strip.append(pictureCard(owner, options.images, image, options));
        if (more) {
            button(strip, `+${others.length - STRIP + 1}`, 'anomalous-wfd-strip-more').onclick = () => {
                ctx.allPictures = true;
                ctx.rerender();
            };
        }
    }
    if (leads.length > 1 || (ctx.allPictures && others.length > STRIP)) side.classList.add('is-tall');
    return side;
}

/** Draws the frame into `main` with the pictures of `view` (a reading view, or null); returns the box for the view's own part. */
export function renderFrame(main, ctx, view) {
    const frame = appendText(main, 'div', '', 'anomalous-wfd-frame');
    const side = renderSide(ctx, view);
    if (side) frame.append(side);
    else frame.classList.add('is-plain');
    return appendText(frame, 'div', '', 'anomalous-wfd-panel');
}
