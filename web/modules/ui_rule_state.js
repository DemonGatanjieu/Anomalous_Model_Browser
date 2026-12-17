/** Local UI only. Keep drafts in their own dialogs, publish only after the server commits. */
import { translate as t } from './locales_gallery.js';
import { reloadMarks } from './ui_visibility.js';

const updates = new EventTarget();
export const levels = ['sensitive', 'adult'];

export async function localRead(route, data, signal) {
    const response = await fetch('/anomalous/' + route, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal,
    });
    if (!response.ok) throw Error(String(response.status));
    return response.json();
}

export function ruleLevel(state, word) {
    if (!state) return '';
    const { config, base } = state;
    return levels.find(level => config[level].includes(word)) ||
        (config.builtin && !config.blocked.includes(word) && levels.find(level => base[level].includes(word))) || '';
}

export function assignTerm(config, base, word, level) {
    for (const key of levels) config[key] = config[key].filter(v => v !== word);
    const original = levels.find(key => base[key].includes(word));
    if (original && !level && !config.blocked.includes(word)) config.blocked.push(word);
    else if (level && original === level && config.builtin) config.blocked = config.blocked.filter(v => v !== word);
    else if (level) config[level].push(word);
}

export function ruleSession(view, render) {
    const { signal, error } = view;
    let state, sequence = 0;
    function receive(value) {
        sequence++;
        state = value;
        render(state);
    }
    async function read() {
        const id = ++sequence;
        try {
            const value = await localRead('rating_rules', {}, signal);
            if (id === sequence && !signal.aborted) receive(value);
        } catch (e) {
            if (!signal.aborted) error.textContent = t(e.message === '403' ? 'rulesLocal' : 'rulesError');
        }
    }
    async function save(change) {
        if (!state) return false;
        error.textContent = '';
        const config = structuredClone(state.config);
        change(config, state.base, state.defaults);
        try {
            const value = await localRead('rating_rules', { revision: state.revision, config });
            updates.dispatchEvent(new CustomEvent('saved', { detail: value }));
            reloadMarks();
            try { localStorage.setItem('amb-rule-update', String(Date.now())); } catch { /* current tab only */ }
            return true;
        } catch (e) {
            if (!signal.aborted) {
                error.textContent = t(e.message === '409' ? 'rulesChanged' : 'rulesError');
                await read();
            }
            return false;
        }
    }
    updates.addEventListener('saved', e => receive(e.detail), { signal });
    window.addEventListener('storage', e => { if (e.key === 'amb-rule-update') void read(); }, { signal });
    // Keep rapid chip edits ordered even when writing the first change takes a moment.
    let saving = read();
    return change => {
        saving = saving.then(() => save(change));
        return saving;
    };
}
