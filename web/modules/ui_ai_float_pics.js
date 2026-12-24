/**
 * Pictures on the AI's canvas card (ui_ai_float.js), so the card in its desktop window needs no trip back to
 * ComfyUI for them: the task's results as a row of the newest few (copilot_events.js pictureRounds), the AI's
 * pick among pictures answered right there (ai_float_state.js pickFloatAsk inline 'picks': press to pick,
 * a corner button to see it big), and a viewer inside the card that goes through them with the arrows (in
 * the desktop window it asks for a taller window). Addresses are made absolute: the desktop window's page
 * has no address of its own to read "/view" against.
 */

import { resolveLocale, translate as t } from './locales.js';
import { outputUrl, pictureKey, uniquePictures } from './ai_task_view.js';
import { pictureRounds } from './copilot_events.js';
import { icon } from './ui_ai_icons.js';
import { growDesktopPip, isDesktopPipOpen } from './ui_ai_float_pip.js';

const ROW = 4;
const VIEW_HEIGHT = 600; // the desktop window grows to this while the viewer shows

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
}

function button(className, label, run, title = '') {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = run;
    if (title) node.title = title;
    return node;
}

const src = image => new URL(outputUrl(image), window.location.href).href;

function thumb(image, className) {
    const frame = el('span', className);
    const img = el('img');
    img.loading = 'lazy';
    img.alt = image.filename || '';
    img.src = src(image);
    img.onerror = () => frame.classList.add('is-gone');
    frame.append(img);
    return frame;
}

/** `task`'s pictures, newest first. */
export const newestPictures = task => uniquePictures(pictureRounds(task).flatMap(round => [...round.images].reverse()));

/** What the results row draws from: made again only when this changed. */
export const shotsKey = (task) => {
    const all = newestPictures(task);
    return JSON.stringify([resolveLocale(), task.id, all.length, all[0] ? pictureKey(all[0]) : '']);
};

/** The results row: how many pictures, the newest few, all of them; each opens `ctx.view(images, image)`. Null before the first. */
export function shotsView(task, ctx) {
    const all = newestPictures(task);
    if (!all.length) return null;
    const box = el('div', 'anomalous-ai-float-shots');
    const head = el('div', 'anomalous-ai-float-shots-head');
    head.append(icon('image', 14), el('span', 'anomalous-ai-float-shots-count', t('aiFloatShots', { count: all.length })),
        button('anomalous-ai-float-link', t('aiFloatShotsAll'), () => ctx.view(all, all[0])));
    const row = el('div', 'anomalous-ai-float-shots-row');
    for (const image of all.slice(0, ROW)) {
        const open = button('anomalous-ai-float-shot', '', () => ctx.view(all, image), image.filename || '');
        open.append(thumb(image, 'anomalous-ai-float-shot-pic'));
        row.append(open);
    }
    box.append(head, row);
    return box;
}

/** The pictures a question is about (the image blocks of its panel), whole, each opening `ctx.view(images, image)`; null without any. */
export function askedView(step, ctx) {
    const images = (step.panel?.blocks || []).filter(block => block.type === 'images').flatMap(block => block.items || []).filter(item => item?.filename);
    if (!images.length) return null;
    const box = el('div', 'anomalous-ai-float-asked');
    for (const image of images.slice(0, ROW)) {
        const open = button('anomalous-ai-float-asked-open', '', () => ctx.view(images, image), t('aiFloatSeeBig'));
        open.append(thumb(image, 'anomalous-ai-float-asked-pic'));
        box.append(open);
    }
    return box;
}

/**
 * The AI's pick among pictures on the card: press one to pick it (one, or several when the question allows), the
 * corner to see it big (`ctx.view(items, item, { pick })`, where it can be picked too), then "That one" sends
 * `ctx.send({ choice })`. Returns the grid and its send button.
 */
export function picksView(block, ctx) {
    const items = block.items;
    const chosen = new Set();
    const frames = new Map();
    const take = button('anomalous-ai-float-option is-main', '', () => void ctx.send({ choice: [...chosen] }));
    const pick = {
        has: id => chosen.has(id),
        toggle(id) {
            if (chosen.has(id)) chosen.delete(id);
            else {
                if (!block.multiple) chosen.clear();
                chosen.add(id);
            }
            mark();
        },
    };
    function mark() {
        for (const [id, frame] of frames) frame.classList.toggle('is-picked', chosen.has(id));
        take.disabled = !chosen.size;
        take.textContent = !chosen.size ? t(block.multiple ? 'aiFloatPickSome' : 'aiFloatPickOne')
            : block.multiple ? t('aiFloatTakeThese', { count: chosen.size }) : t('copilotTakeIt');
    }
    const grid = el('div', 'anomalous-ai-float-picks');
    items.forEach((item, at) => {
        const frame = el('div', 'anomalous-ai-float-pick');
        const press = button('anomalous-ai-float-pick-press', '', () => pick.toggle(item.id), item.filename || '');
        press.append(thumb(item, 'anomalous-ai-float-pick-pic'), el('span', 'anomalous-ai-float-pick-number', at + 1));
        if (item.recommended) press.append(el('span', 'anomalous-ai-float-pick-tag', t('aiPanelRecommended')));
        press.setAttribute('aria-label', t('aiFloatPickNumber', { number: at + 1 }));
        const big = button('anomalous-ai-float-pick-big', '', () => ctx.view(items, item, { pick, numbered: true }), t('aiFloatSeeBig'));
        big.append(icon('expand', 12));
        frame.append(press, big);
        frames.set(item.id, frame);
        grid.append(frame);
    });
    mark();
    return [grid, take];
}

/** Release the viewer whenever its card stops showing this task. */
export function closeViewer(card) {
    if (!card) return;
    card.querySelector(':scope > .anomalous-ai-float-viewer')?.remove();
    card.classList.remove('is-viewing');
}

/**
 * The viewer, in `card` in place of its body: `images` from `image` on, ‹ › and the arrow keys going through them,
 * Esc or "Back" closing it. With `pick` (picksView's), "Pick this one" there too.
 */
export function openViewer(card, images, image, { pick = null, numbered = false } = {}) {
    closeViewer(card);
    let at = Math.max(0, images.findIndex(item => pictureKey(item) === pictureKey(image)));
    const viewer = el('div', 'anomalous-ai-float-viewer');
    viewer.tabIndex = -1;
    viewer.setAttribute('role', 'dialog');
    viewer.setAttribute('aria-label', t('aiFloatViewer'));
    const back = button('anomalous-ai-float-link anomalous-ai-float-viewer-back', '', () => close());
    back.append(icon('chevronLeft', 13), el('span', '', t('aiFloatViewerBack')));
    const count = el('span', 'anomalous-ai-float-viewer-count');
    const top = el('div', 'anomalous-ai-float-viewer-top');
    top.append(back, count);
    const stage = el('div', 'anomalous-ai-float-viewer-stage');
    const img = el('img', 'anomalous-ai-float-viewer-pic');
    const prev = button('anomalous-ai-float-viewer-step is-prev', '', () => go(-1), t('aiFloatViewerPrev'));
    prev.append(icon('chevronLeft', 18));
    const next = button('anomalous-ai-float-viewer-step is-next', '', () => go(1), t('aiFloatViewerNext'));
    next.append(icon('chevronRight', 18));
    stage.append(img, prev, next);
    const choose = pick ? button('anomalous-ai-float-option', '', () => { pick.toggle(images[at].id); show(); }) : null;
    viewer.append(top, stage, ...(choose ? [choose] : []));
    function show() {
        const item = images[at];
        img.src = src(item);
        img.alt = item.filename || '';
        count.textContent = numbered ? t('aiFloatPickNumber', { number: at + 1 }) : `${at + 1} / ${images.length}`;
        prev.hidden = next.hidden = images.length < 2;
        if (choose) {
            const mine = pick.has(item.id);
            choose.classList.toggle('is-picked', mine);
            choose.textContent = t(mine ? 'aiFloatPicked' : 'aiFloatPickThis');
        }
    }
    function go(step) {
        at = (at + step + images.length) % images.length;
        show();
    }
    function close() {
        if (viewer.parentElement === card) closeViewer(card);
    }
    viewer.addEventListener('keydown', (event) => {
        event.stopPropagation(); // the arrows here are not the canvas's
        if (event.key === 'ArrowLeft') go(-1);
        else if (event.key === 'ArrowRight') go(1);
        else if (event.key === 'Escape') close();
    });
    show();
    card.classList.add('is-viewing');
    card.querySelector(':scope > .anomalous-ai-float-head').after(viewer);
    if (isDesktopPipOpen()) growDesktopPip(VIEW_HEIGHT);
    viewer.focus({ preventScroll: true });
}
