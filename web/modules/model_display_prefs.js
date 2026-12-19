/**
 * Browser-local display preferences for the Models page (pure state & storage, no DOM required):
 * - `tagBar`: 'auto' (default) | 'show' | 'hide'
 * - `baseBar`: true (default) | false
 * - `cardFilename`: true (default) | false (secondary physical filename line below model name)
 * - `cardBadges`: 'always' (default) | 'hover' | 'hide' (top-left base/source badge & version pill)
 */

export const MODEL_DISPLAY_KEY = 'anomalous.modelDisplay';
export const TAG_BAR_MODES = ['auto', 'show', 'hide'];
export const CARD_BADGE_MODES = ['always', 'hover', 'hide'];

export const DEFAULT_MODEL_DISPLAY = Object.freeze({
    tagBar: 'auto',
    baseBar: true,
    cardFilename: true,
    cardBadges: 'always',
});

const listeners = new Set();

export function normalizeModelDisplay(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
        tagBar: TAG_BAR_MODES.includes(src.tagBar) ? src.tagBar : DEFAULT_MODEL_DISPLAY.tagBar,
        baseBar: typeof src.baseBar === 'boolean' ? src.baseBar : DEFAULT_MODEL_DISPLAY.baseBar,
        cardFilename: typeof src.cardFilename === 'boolean' ? src.cardFilename : DEFAULT_MODEL_DISPLAY.cardFilename,
        cardBadges: CARD_BADGE_MODES.includes(src.cardBadges) ? src.cardBadges : DEFAULT_MODEL_DISPLAY.cardBadges,
    };
}

function readStored(storage) {
    try {
        const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
        const text = store?.getItem?.(MODEL_DISPLAY_KEY);
        return text ? normalizeModelDisplay(JSON.parse(text)) : { ...DEFAULT_MODEL_DISPLAY };
    } catch {
        return { ...DEFAULT_MODEL_DISPLAY };
    }
}

function writeStored(prefs, storage) {
    try {
        const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
        store?.setItem?.(MODEL_DISPLAY_KEY, JSON.stringify(prefs));
    } catch { /* storage disabled: keep in-memory behavior cleanly */ }
}

/** Current normalized Models page display preferences. */
export function modelDisplayPrefs(storage) {
    return readStored(storage);
}

/** Whether any preference differs from the default. */
export function hasCustomModelDisplay(prefs = modelDisplayPrefs()) {
    return prefs.tagBar !== DEFAULT_MODEL_DISPLAY.tagBar
        || prefs.baseBar !== DEFAULT_MODEL_DISPLAY.baseBar
        || prefs.cardFilename !== DEFAULT_MODEL_DISPLAY.cardFilename
        || prefs.cardBadges !== DEFAULT_MODEL_DISPLAY.cardBadges;
}

/** Saves a partial update and notifies subscribers with `(next, prev)`. */
export function setModelDisplayPrefs(patch, storage) {
    const prev = readStored(storage);
    const next = normalizeModelDisplay({ ...prev, ...(patch || {}) });
    const changed = next.tagBar !== prev.tagBar
        || next.baseBar !== prev.baseBar
        || next.cardFilename !== prev.cardFilename
        || next.cardBadges !== prev.cardBadges;
    writeStored(next, storage);
    if (changed && !storage) {
        for (const fn of [...listeners]) {
            try { fn(next, prev); } catch { /* isolate listener failures */ }
        }
    }
    return next;
}

/** Restores all Models page display preferences to defaults. */
export function resetModelDisplayPrefs(storage) {
    return setModelDisplayPrefs(DEFAULT_MODEL_DISPLAY, storage);
}

/** Subscribes to preference changes; returns an unsubscribe function. */
export function onModelDisplayChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}
