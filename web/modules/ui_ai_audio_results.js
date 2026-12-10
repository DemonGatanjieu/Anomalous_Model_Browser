/**
 * The audio an AI's step made (a speak step's results `{type: 'audio', file: "audio/<character>/<name>.flac"}`,
 * api/ai_tasks.py), under that step in the co-pilot's conversation (ui_copilot_stream.js): each file with its
 * name and a player that loads only when played, and "在音频库里找" opening Anomalous's audio gallery, where the
 * file is kept with the others. Names go in as text; the file is read through ComfyUI's /api/view (output).
 */

import { translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';

const SHOWN = 12;

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

/** ComfyUI's address for an output file given as "subfolder/name". */
export function audioUrl(file) {
    const path = String(file || '').replace(/\\/g, '/');
    const cut = path.lastIndexOf('/');
    const query = new URLSearchParams({ filename: path.slice(cut + 1), subfolder: cut > 0 ? path.slice(0, cut) : '', type: 'output' });
    return `/api/view?${query}`;
}

/** The step's audio files, or null when it made none. `ctx.owner`: Anomalous's window. */
export function audioResults(step, ctx) {
    const files = [...new Set((step?.results || []).filter(result => result?.type === 'audio' && result.file).map(result => result.file))];
    if (!files.length) return null;
    const box = el('div', 'anomalous-ai-audio-results');
    for (const file of files.slice(0, SHOWN)) {
        const row = el('div', 'anomalous-ai-audio-row');
        const name = el('span', 'anomalous-ai-audio-name', file.split('/').pop());
        name.title = file;
        const player = el('audio', 'anomalous-ai-audio-player');
        player.controls = true;
        player.preload = 'none';
        player.src = audioUrl(file);
        row.append(icon('pulse', 14), name, player);
        box.append(row);
    }
    if (files.length > SHOWN) box.append(el('div', 'anomalous-ai-audio-more', t('aiAudioMore', { count: files.length - SHOWN })));
    const find = el('button', 'anomalous-copilot-chip is-quiet anomalous-ai-audio-find', t('aiAudioFind'));
    find.type = 'button';
    find.onclick = () => ctx?.owner?.show?.({ page: 'audio-gallery' });
    box.append(find);
    return box;
}
