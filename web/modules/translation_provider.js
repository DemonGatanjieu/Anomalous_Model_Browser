/**
 * Which provider translates prompts: "auto" (DeepL with a saved key, then Google's free endpoint, then
 * MyMemory: translation_routes.py) or one of them alone. translation_service.js sends it with every
 * translation, ui_translation_source.js shows it and lets the user change it; remembered in this browser.
 * Also what the last translation said (which provider did it, or why the chosen one did not), so the pill
 * tells the truth after a fall back. No DOM.
 */

const KEY = 'anomalous_translation_provider';
export const TRANSLATION_PROVIDERS = Object.freeze(['auto', 'deepl', 'google', 'mymemory']);

const listeners = new Set();
let chosen = null; // read once; kept here too when the browser keeps nothing
let last = null;

/** The provider prompts are translated by: 'auto', 'deepl', 'google' or 'mymemory'. */
export function translationProvider() {
    if (chosen === null) {
        let saved = null;
        try { saved = localStorage.getItem(KEY); } catch { /* not kept in this browser */ }
        chosen = TRANSLATION_PROVIDERS.includes(saved) ? saved : 'auto';
    }
    return chosen;
}

export function setTranslationProvider(provider) {
    if (!TRANSLATION_PROVIDERS.includes(provider) || provider === translationProvider()) return;
    chosen = provider;
    try { localStorage.setItem(KEY, provider); } catch { /* kept for this visit only */ }
    last = null;
    tell();
}

/** The last translation the server answered: { provider, engine, ok, code, deeplError }, or null before one. */
export function lastTranslation() {
    return last;
}

/** Called by translation_service.js with each answer from the server (not a cached or cancelled one). */
export function noteTranslation({ provider, engine = null, ok, code = null, deeplError = null }) {
    last = Object.freeze({ provider, engine, ok: Boolean(ok), code, deeplError });
    tell();
}

/**
 * What the pill says for `provider` after `said` (the last answer): { provider, engine, state, code }.
 * state: 'idle' (nothing translated since it was chosen), 'ok', 'fell_back' (Auto: DeepL did not translate,
 * `engine` did; `code` is DeepL's reason) or 'failed' (`engine`, null when every provider was asked, did not;
 * `code` says why).
 */
export function sourceState(provider, said = last) {
    const fresh = said && said.provider === provider ? said : null;
    const chosen = provider === 'auto' ? null : provider;
    if (!fresh) return { provider, engine: chosen, state: 'idle', code: null };
    if (!fresh.ok) return { provider, engine: fresh.engine || chosen, state: 'failed', code: fresh.code || 'failed' };
    if (!chosen && fresh.deeplError && fresh.engine !== 'deepl') {
        return { provider, engine: fresh.engine, state: 'fell_back', code: fresh.deeplError };
    }
    return { provider, engine: fresh.engine || chosen, state: 'ok', code: null };
}

/** `listener()` after a change of provider or a new answer; returns the way to stop. */
export function onTranslationSource(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function tell() {
    for (const listener of [...listeners]) {
        try { listener(); } catch (error) { console.warn('[AMB] Translation source listener failed.', error); }
    }
}
