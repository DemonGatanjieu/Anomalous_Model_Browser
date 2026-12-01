/**
 * Prompt Studio's saved prompts: the prompt-kind material files, two cards each at most (its
 * positive and its negative text), and saving a new one. A prompt's first tag is its group (a job sheet frame is kept
 * under its workflow's name: the frame's first positive and negative as one prompt, each other box as one more).
 * The list is asked for every time; a prompt's text is read once, since a saved prompt's text never changes (only
 * its name).
 */

import { materialPromptText } from './material_prompt_data.js';
import { categorizePromptSnippet } from './prompt_composition.js';
import { jsonResponse } from './ui_dom.js';

const texts = new Map(); // `${filename}|${timestamp}` -> { positive, negative }

async function promptText(item, signal) {
    const key = `${item.filename}|${item.timestamp || 0}`;
    if (!texts.has(key)) {
        const response = await fetch(`/anomalous/material_full?include_workflow=0&filename=${encodeURIComponent(item.filename)}`, { signal });
        const payload = await jsonResponse(response, 'material load failed');
        if (payload.status !== 'success') throw new Error('materialDetailLoadError');
        texts.set(key, materialPromptText(payload));
    }
    return texts.get(key);
}

/** Every saved prompt as cards { id, filename, title, content, role, group }, newest first. */
export async function loadPromptSourceCards(signal) {
    const cards = [];
    const seen = new Set();
    let page = 1;
    let pages = 1;
    do {
        signal.throwIfAborted();
        const response = await fetch(`/anomalous/materials?category=prompts&limit=100&page=${page}`, { signal });
        const payload = await jsonResponse(response, 'materialLoadError');
        if (payload.status !== 'success' || !Array.isArray(payload.materials)) throw new Error('materialLoadError');
        pages = Number(payload.pages) || 1;
        for (const item of payload.materials) {
            if (seen.has(item.filename)) continue;
            seen.add(item.filename);
            const prompts = await promptText(item, signal);
            for (const role of ['positive', 'negative']) {
                const content = prompts[role]?.trim();
                if (content) cards.push({ id: `mat_${role}_${item.filename}`, filename: item.filename, title: item.name || item.filename, content, role, group: String(item.tags?.[0] || '') });
            }
        }
        page++;
    } while (page <= pages);
    signal.throwIfAborted();
    return cards;
}

const MAX_TAG = 60;

/**
 * Saves `positive` and `negative` (either may be empty) as one prompt named `name`, in `group` when given. Returns
 * { status: 'saved', filename } or { status: 'duplicate', name } when the same prompt is saved already.
 */
export async function savePromptPair({ name, positive = '', negative = '', group = '' }) {
    const texts = { positive: positive.trim(), negative: negative.trim() };
    const parts = ['positive', 'negative'].filter(role => texts[role]).map(role => ({
        name, role, enabled: true,
        category: role === 'negative' ? 'base' : categorizePromptSnippet(texts[role]),
        positive: role === 'positive' ? texts.positive : '',
        negative: role === 'negative' ? texts.negative : '',
    }));
    const response = await fetch('/anomalous/save_prompt_plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, tags: group.trim() ? [group.trim().slice(0, MAX_TAG)] : [], plan: { version: 2, ...texts, parts } }),
    });
    if (response.status === 409) {
        const duplicate = await response.json();
        return { status: 'duplicate', name: duplicate.name || name };
    }
    const payload = await jsonResponse(response, 'prompt save failed');
    if (payload.status !== 'success') throw new Error('prompt save failed');
    return { status: 'saved', filename: payload.filename };
}

/**
 * Keeps a job sheet frame in `group`: `cards` ([{role, text, label}], its first positive and first negative first)
 * as prompts named `name`: those two as one, every other box as one more named `name · label`. Returns
 * { saved, duplicate } (how many cards of each).
 */
export async function savePromptFrame({ name, group, cards }) {
    const pairs = [];
    const rest = [...cards];
    const first = rest.findIndex(card => card.role === 'positive');
    const main = first >= 0 ? rest.splice(first, 1)[0] : null;
    const firstNegative = rest.findIndex(card => card.role === 'negative');
    const negative = firstNegative >= 0 ? rest.splice(firstNegative, 1)[0] : null;
    if (main || negative) pairs.push({ name, positive: main?.text || '', negative: negative?.text || '' });
    for (const card of rest) pairs.push({ name: `${name} · ${card.label}`, [card.role]: card.text });
    // Counted in cards, as the library shows them; the main pair saved last, so it is the newest and listed first.
    const counts = { saved: 0, duplicate: 0 };
    for (const pair of pairs.reverse()) {
        const result = await savePromptPair({ ...pair, group });
        counts[result.status === 'duplicate' ? 'duplicate' : 'saved'] += [pair.positive, pair.negative].filter(Boolean).length;
    }
    return counts;
}

/** Saves `content` as a prompt of `role` named `name` (savePromptPair with the one text). */
export function savePromptCard({ name, content, role }) {
    return savePromptPair(role === 'negative' ? { name, negative: content } : { name, positive: content });
}
