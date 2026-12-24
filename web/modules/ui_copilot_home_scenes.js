/**
 * Parts of the co-pilot's start (ui_copilot_home.js) under its box: the strip that says what the way to start just
 * picked will do and leave alone, and the chips for the canvas in front. They only draw; what a press does is the
 * start's (`pick`).
 */

import { translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { canvasStarts, startOf } from './ai_start_scenes.js';
import { STARTERS, VOICE, cardTags, readyLines } from './ui_ai_starter_sheet.js';

const FORMED = ['say', 'picture', 'plan']; // their full form asks for more than the box does

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(className, text, onClick) {
    const node = el('button', className, text);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

const cardOf = id => [...STARTERS, VOICE].find(card => card.id === id);

/**
 * The strip for picked way to start `start`: its name, what it makes sure of, what is missing for it here
 * (`data`: GET /anomalous/ai_starters, null until read), and `acts` {picture, another, form} (each shown when
 * given) with `drop()` to go without it.
 */
export function startStrip(start, data, acts) {
    const card = cardOf(start.scene);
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
    for (const tag of cardTags(card, data || {})) line('check', t(`copilotStartSure_${tag}`), 'sure');
    for (const { text } of readyLines(card, data).slice(1).filter(item => !item.ok)) line('alert', text, 'lacks'); // the first is whether an AI ever came: said over the list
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

/** At most three chips for the canvas in front, its state as their label; a failure's words under them. */
export function canvasChips(sense, pick) {
    const box = el('div', 'anomalous-copilot-home-wishes');
    const chips = el('div', 'anomalous-copilot-home-chips');
    for (const id of canvasStarts(sense)) {
        const start = startOf(id);
        const chip = button(`anomalous-copilot-chip is-wish${id === 'error' ? ' is-alert' : ''}`, start.name, () => pick(start));
        chip.dataset.start = id;
        chips.append(chip);
    }
    box.append(el('div', 'anomalous-copilot-home-label', canvasLabel(sense)), chips);
    if (sense.state === 'failed') box.append(el('div', 'anomalous-copilot-home-why', sense.why));
    return box;
}
