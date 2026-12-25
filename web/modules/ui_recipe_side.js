/**
 * The frame both views of a workflow's details share (阅读 and 参数): its pictures at the left, the view
 * at the right, so switching the view or the preset keeps one's place. The pictures are of the values shown:
 * for the workflow's own the ones its reading view keeps (with their captions), else the one it was saved
 * from, the newest made with them or its cover; for a preset the newest made with its values, or a line that
 * none was. Under it the others made with these values, each ⇄ to compare. A workflow without any picture
 * has the view alone.
 */

import { translate as t } from './locales.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { appendRecipeCover } from './ui_recipe_models.js';
import { outputImageUrl, pictureCard } from './ui_recipe_gallery.js';
import { newestPicture } from './ui_preset_cards.js';
import { focusTest } from './recipe_focus.js';

const STRIP = 4; // the others in one row; a press shows them all
const same = (a, b) => a.filename === b.filename && (a.subfolder || '') === (b.subfolder || '');

const keptPictures = view => (view?.blocks || []).filter(block => block.type === 'pictures').flatMap(block => block.items)
    .map(item => ({ filename: item.filename, subfolder: item.subfolder, type: 'output', caption: item.caption }));

/** The pictures shown large for the values shown; `view`: the reading view on the page, or null. */
function leadPictures(ctx, view, made) {
    const newest = newestPicture(ctx, ctx.notebook);
    const latest = made[0] || (newest && { ...newest, type: 'output' });
    if (ctx.view.filename) return latest ? [latest] : [];
    const kept = keptPictures(view);
    if (kept.length) return kept;
    const source = outputImageUrl(ctx.recipe.source_image) ? ctx.recipe.source_image : null;
    const lead = source || latest || ctx.gallery.images[0];
    return lead ? [lead] : [];
}

function leadPicture(side, ctx, image, options) {
    const figure = appendText(side, 'figure', '', 'anomalous-wfd-lead');
    const card = pictureCard(ctx.owner, options.images, image, { ...options, large: true });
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
    const { owner, recipe, parameterGallery, notebook } = ctx;
    const ready = parameterGallery.status === 'ready';
    const made = ready ? parameterGallery.images : [];
    const leads = leadPictures(ctx, view, made);
    const side = document.createElement('aside');
    side.className = 'anomalous-wfd-side';
    const others = made.filter(image => !leads.some(lead => same(lead, image)));
    const options = {
        host: side, images: [...leads, ...others], focus: focusTest(recipe),
        compareOthers: notebook ? [{ label: t('compareWithDefault'), side: { workflow: recipe.workflow, label: t('workflowOwnValues') } }] : [],
    };
    for (const lead of leads) leadPicture(side, ctx, lead, options);
    if (!leads.length) {
        const place = appendText(side, 'div', '', 'anomalous-wfd-lead');
        if (ctx.view.filename) appendText(place, 'p', t(ready ? 'presetNoPicture' : 'recipeGalleryLoading'), 'anomalous-wfd-lead-none');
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
