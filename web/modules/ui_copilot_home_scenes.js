/**
 * Parts of the co-pilot's start (ui_copilot_home.js) under its box: the rows for someone new (a picture, a
 * name and a sentence ready to use, read without opening anything), the strip that says what the way to start
 * just picked will do and leave alone, and the chips for the canvas in front. They only draw; what a press
 * does is the start's (`pick`).
 */

import { translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { canvasStarts, newcomerStarts, startOf, startSentences } from './ai_start_scenes.js';
import { starterArt } from './ui_ai_starter_cards.js';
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
 * The rows for someone new. A row's button is its name and covers the row; the sentence under it is what the
 * press writes (a way to start with a form of its own says what it is instead, with an arrow). `picked`: the
 * one in the box now.
 */
export function startRows(sense, picked, pick) {
    const box = el('div', 'anomalous-copilot-home-starts');
    box.append(el('div', 'anomalous-copilot-home-label', t('copilotStartsLabel')));
    for (const id of newcomerStarts(sense)) {
        const start = startOf(id);
        const row = el('div', `anomalous-copilot-home-start${id === picked ? ' is-on' : ''}`);
        row.dataset.start = id;
        const holder = el('span', 'anomalous-copilot-home-start-art');
        holder.append(starterArt(cardOf(id), '', 20));
        const words = el('div', 'anomalous-copilot-home-start-words');
        const head = el('div', 'anomalous-copilot-home-start-head');
        const open = button('anomalous-copilot-home-start-open', start.name, () => pick(start));
        head.append(open);
        if (id === 'try') head.append(el('span', 'anomalous-copilot-home-start-first', t('copilotStartFirst')));
        const said = start.form || id === 'try' ? t(`aiStart_${id}_body`) : t('copilotStartSays', { words: startSentences(id)[0] });
        words.append(head, el('span', 'anomalous-copilot-home-start-say', said));
        row.append(holder, words, ...(start.form ? [icon('chevronRight', 15)] : []));
        box.append(row);
    }
    return box;
}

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
export function canvasChips(sense, newcomer, pick) {
    const box = el('div', 'anomalous-copilot-home-wishes');
    const chips = el('div', 'anomalous-copilot-home-chips');
    for (const id of canvasStarts(sense, newcomer)) {
        const start = startOf(id);
        const chip = button(`anomalous-copilot-chip is-wish${id === 'error' ? ' is-alert' : ''}`, start.name, () => pick(start));
        chip.dataset.start = id;
        chips.append(chip);
    }
    box.append(el('div', 'anomalous-copilot-home-label', canvasLabel(sense)), chips);
    if (sense.state === 'failed') box.append(el('div', 'anomalous-copilot-home-why', sense.why));
    return box;
}
