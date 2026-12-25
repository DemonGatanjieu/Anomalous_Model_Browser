/**
 * Parts of the co-pilot's start (ui_copilot_home.js) right under its box: the strip that says what the way to start just
 * picked will do and leave alone, and a line of chips for the canvas in front, or for the picture in the box. They only
 * draw; what a press does is the start's (`pick`).
 */

import { translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { PICTURE_STARTS, canvasAsks, readyLines, startOf, sureOf } from './ai_start_scenes.js';
import { button, el } from './ui_dom.js';

const FORMED = ['say']; // its form also asks what to build from

/**
 * The strip for picked way to start `start`: its name, what it makes sure of, what is missing for it here
 * (`data`: GET /anomalous/ai_starters, null until read), and `acts` {picture, another, form} (each shown when
 * given) with `drop()` to go without it.
 */
export function startStrip(start, data, acts) {
    const box = el('div', 'anomalous-copilot-home-strip');
    const head = el('div', 'anomalous-copilot-home-strip-head');
    const close = button('anomalous-copilot-home-strip-close', '', acts.drop);
    close.append(icon('close', 13));
    close.title = t('copilotStartDrop');
    close.setAttribute('aria-label', t('copilotStartDrop'));
    head.append(icon(start.icon, 16), el('span', 'anomalous-copilot-home-strip-name', start.name), close);
    box.append(head);
    const line = (name, words, kind) => {
        const node = el('div', `anomalous-copilot-home-strip-line is-${kind}`);
        node.append(icon(name, 14), el('span', '', words));
        box.append(node);
    };
    for (const tag of sureOf(start.scene, data)) line('check', t(`copilotStartSure_${tag}`), 'sure');
    for (const { text } of readyLines(start.scene, data).filter(item => !item.ok)) line('alert', text, 'lacks');
    const row = el('div', 'anomalous-copilot-home-strip-acts');
    if (acts.picture) row.append(button('anomalous-copilot-link', t('copilotStartPicture'), acts.picture));
    if (acts.another) row.append(button('anomalous-copilot-link', t('copilotStartAnother'), acts.another));
    if (acts.form && FORMED.includes(start.scene)) row.append(button('anomalous-copilot-link', t('copilotStartForm'), acts.form));
    if (row.children.length) box.append(row);
    return box;
}

/** What the canvas in front is like, as the chips' label. */
export function canvasLabel(sense) {
    if (sense.state === 'empty') return t('copilotCanvasEmpty');
    const canvas = sense.name ? t('copilotCanvasNamed', { name: sense.name }) : t('copilotCanvasThis');
    return t({ failed: 'copilotCanvasFailed', picture: 'copilotCanvasPicture', plain: 'copilotCanvasPlain' }[sense.state], { canvas });
}

function chipLine(label, ids, pick) {
    const box = el('div', 'anomalous-copilot-home-wishes');
    const chips = el('div', 'anomalous-copilot-home-chips');
    for (const id of ids) {
        const start = startOf(id);
        const chip = button(`anomalous-copilot-chip is-wish${id === 'error' ? ' is-alert' : ''}`, start.name, () => pick(start));
        chip.dataset.start = id;
        chips.append(chip);
    }
    box.append(el('div', 'anomalous-copilot-home-label', label), chips);
    return box;
}

/** What to do with the picture in the box. */
export const pictureChips = pick => chipLine(t('copilotPictureHere'), PICTURE_STARTS, pick);

/** Everything there is to ask about the canvas in front, its state as the label; a failure's words under them. Null on an empty canvas. */
export function canvasChips(sense, pick) {
    if (sense.state === 'empty') return null;
    const box = chipLine(canvasLabel(sense), canvasAsks(sense), pick);
    if (sense.state === 'failed') box.append(el('div', 'anomalous-copilot-home-why', sense.why));
    return box;
}
