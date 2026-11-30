/**
 * Every picture a task made, at one look (ui_copilot.js "Results" in its head): the rounds newest first,
 * each with when it was and how many, the pictures in a grid that opens the viewer with the arrows
 * going through all of them. For a long task with dozens of pictures, instead of scrolling the
 * conversation back.
 */

import { translate as t } from './locales.js';
import { outputUrl } from './ai_task_view.js';
import { pictureRounds } from './copilot_events.js';
import { icon } from './ui_ai_icons.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

const when = seconds => new Date(seconds * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Draws `task`'s pictures into `box`. `ctx`: {openPictures(images, image), back(), lens}. */
export function drawShelf(box, task, ctx) {
    const rounds = pictureRounds(task);
    const all = rounds.flatMap(round => round.images);
    const head = el('div', 'anomalous-copilot-shelf-head');
    const back = el('button', 'anomalous-copilot-back');
    back.type = 'button';
    back.append(icon('chevronLeft', 15), el('span', '', t('copilotBackToTalk')));
    back.onclick = ctx.back;
    head.append(back, el('span', 'anomalous-copilot-shelf-title', t('copilotShelfTitle', { count: all.length })));
    const body = el('div', 'anomalous-copilot-shelf');
    if (!rounds.length) body.append(el('div', 'anomalous-copilot-quiet', t('copilotShelfNone')));
    rounds.forEach((round, at) => {
        const section = el('section', 'anomalous-copilot-shelf-round');
        section.append(el('div', 'anomalous-copilot-shelf-round-head', t('copilotRound', { number: rounds.length - at, time: when(round.at), count: round.images.length })));
        const grid = el('div', 'anomalous-copilot-shelf-grid');
        for (const image of round.images) {
            const frame = el('button', 'anomalous-copilot-pic');
            frame.type = 'button';
            const token = ctx.lens?.pictureToken(image);
            if (token) {
                frame.classList.add('is-veiled');
                frame.append(el('span', 'anomalous-copilot-pic-token', token));
            } else {
                const img = el('img');
                img.loading = 'lazy';
                img.alt = image.filename || '';
                img.src = outputUrl(image);
                img.onerror = () => frame.classList.add('is-gone');
                frame.append(img);
            }
            frame.title = image.filename || '';
            frame.onclick = () => ctx.openPictures(all, image);
            grid.append(frame);
        }
        section.append(grid);
        body.append(section);
    });
    box.replaceChildren(head, body);
}
