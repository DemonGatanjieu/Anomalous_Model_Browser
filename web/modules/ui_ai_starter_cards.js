/**
 * The AI starter cards as a grid: a picture (web/assets/start_*.webp, drawn with ChatGPT in the style of the
 * others), a name, one short line, and under it, quietly, what the card makes sure of (its tags; the longer
 * words for each on hover). Under the six a slim bar for "Voice a script". The home page's "Let the AI do it"
 * (ui_ai_starters.js) and the AI page with no task yet (ui_ai_workbench.js) show the same grid.
 */

import { translate as t } from './locales.js';
import { fadeIn } from './ui_ai_art.js';
import { icon } from './ui_ai_icons.js';
import { STARTERS, VOICE, cardTags } from './ui_ai_starter_sheet.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

function button(className, onClick) {
    const node = el('button', className);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

/** What the cards need from the server (the app that came last, saved workflows, what a card makes sure of); null from an older server. */
export function readStarters() {
    return fetch('/anomalous/ai_starters').then(response => (response.ok ? response.json() : null)).catch(() => null);
}

/** The picture of card `starter` with `className`; its icon when the picture is missing. */
export function starterArt(starter, className, size = 28) {
    if (starter.art === false) return icon(starter.icon, size);
    const art = el('img', className);
    art.alt = '';
    art.decoding = 'async';
    art.onerror = () => art.replaceWith(icon(starter.icon, size));
    art.src = new URL(`../assets/start_${starter.id}.webp`, import.meta.url).href;
    return fadeIn(art);
}

/** A starter card; `reading` is the server's data on its way (whether downloads ask first is known then). */
function card(starter, reading, onPick) {
    const node = button('anomalous-ai-start-card', () => onPick(starter.id));
    node.dataset.starter = starter.id;
    const sure = el('span', 'anomalous-ai-start-card-sure');
    const show = (data) => {
        const tags = cardTags(starter, data || {});
        sure.replaceChildren(icon('check', 12), el('span', '', tags.map(tag => t(`aiStartTag_${tag}`)).join(' · ')));
        node.title = tags.map(tag => t('aiStartTagLine', { tag: t(`aiStartTag_${tag}`), hint: t(`aiStartTagHint_${tag}`) })).join('\n');
    };
    show(null);
    void reading.then(data => data && show(data));
    node.append(starterArt(starter, 'anomalous-ai-start-card-art'), el('span', 'anomalous-ai-start-card-title', t(`aiStart_${starter.id}_title`)),
        el('span', 'anomalous-ai-start-card-body', t(`aiStart_${starter.id}_body`)), sure);
    return node;
}

/** The six starter cards and, under them, the slim bar of "Voice a script"; a press calls `onPick(id)`. `reading`: readStarters() on its way. */
export function starterGrid(reading, onPick) {
    const grid = el('div', 'anomalous-ai-start-cards');
    const voice = button('anomalous-ai-start-voice', () => onPick(VOICE.id));
    voice.dataset.starter = VOICE.id;
    voice.append(icon(VOICE.icon, 18), el('span', 'anomalous-ai-start-voice-title', t('aiStart_voice_title')),
        el('span', 'anomalous-ai-start-voice-body', t('aiStart_voice_body')), icon('chevronRight', 14));
    grid.append(...STARTERS.map(starter => card(starter, reading, onPick)), voice);
    return grid;
}
