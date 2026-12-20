/** Media identity and screen policy. No AI task context or persistent unlocks. */
/** Off, light, standard, green (a demo: nothing may be revealed) and your own choice per rating. */
export const modes = ['all', 'blur', 'hide', 'sfw', 'custom'];
export const ratings = ['safe', 'sensitive', 'adult', 'unknown'];
export const visibilityKey = 'anomalous_content_visibility';
export const customKey = 'anomalous_content_custom';
/** What 「自定义」 decides, and what each rating gets there: show, blur or hide. */
export const customRatings = ['sensitive', 'adult', 'unknown'];
export const customRows = ['sensitive', 'adult', 'unknown', 'manual'];
export const customChoices = ['show', 'blur', 'hide'];
const CUSTOM_START = { sensitive: 'blur', adult: 'hide', unknown: 'show', manual: 'hide' };
export function screenRating(item) {
    return item?.stamp ? item.rating : null;
}

export function initialMode() {
    try {
        const value = localStorage.getItem(visibilityKey);
        if (modes.includes(value)) return value;
    } catch { /* private window */ }
    return 'all';
}

/** The saved custom choices; anything missing or unreadable starts like 「标准」. */
export function initialCustom() {
    const choices = { ...CUSTOM_START };
    try {
        const saved = JSON.parse(localStorage.getItem(customKey) || '{}');
        for (const row of customRows) {
            if (customChoices.includes(saved?.[row])) choices[row] = saved[row];
        }
    } catch { /* private window or a broken value */ }
    return choices;
}

/** Only the three rating keys (sent to server endpoints that filter by content rating). */
export function customRatingChoices(custom = CUSTOM_START) {
    return Object.fromEntries(customRatings.map(rating => [rating, customChoices.includes(custom?.[rating]) ? custom[rating] : CUSTOM_START[rating]]));
}

/** How Row 4 handles manually veiled items: 'show' (off), 'blur' (light), or 'hide' (honor rules / block in sfw). */
export function manualPolicy(mode, custom = CUSTOM_START) {
    if (mode === 'all') return 'show';
    if (mode === 'blur') return 'blur';
    if (mode === 'sfw') return 'hide';
    if (mode === 'custom') return customChoices.includes(custom?.manual) ? custom.manual : 'hide';
    return 'hide';
}

/** Whether manually 「不显示」 items appear in normal UI lists (Option B: UI-only, never AI/MCP). */
export function showsHiddenItems(mode, custom = CUSTOM_START) {
    return mode !== 'sfw' && manualPolicy(mode, custom) !== 'hide';
}

/** "show", "blur" or "hide". `veil`: what you kept out of sight yourself (media_veils.js), governed
 * by Row 4 (`manualPolicy`): "all" shows in UI, "blur" blurs, "hide" honors per-item manual rules,
 * "sfw" blocks all with no peek, and "gone" (the 「不显示」 view) blurs whatever the rating except in "sfw". */
export function policy(mode, rating, veil = '', custom = CUSTOM_START) {
    if (veil === 'gone') return mode === 'sfw' ? 'hide' : 'blur';
    const state = mode === 'all' || rating === 'safe' ? 'show'
        : mode === 'custom' ? custom[rating] || 'show'
            : mode === 'sfw' || mode === 'hide' && rating === 'adult' ? 'hide'
                : rating === 'unknown' ? 'show' : 'blur';
    if (!veil) return state;
    if (mode === 'sfw') return 'hide';
    const manual = manualPolicy(mode, custom);
    if (manual === 'show') return state;
    if (manual === 'blur') return state === 'hide' ? 'hide' : 'blur';
    if (veil === 'hide' || veil === 'cover') return 'hide';
    if (veil === 'blur' && state === 'show') return 'blur';
    return state;
}

/** What a level does to sensitive, R18+, unrated and manual veils, as the four rows the shield shows. */
export function choicesOf(mode, custom = CUSTOM_START) {
    const out = Object.fromEntries(customRatings.map(rating => [rating, policy(mode, rating, '', custom)]));
    out.manual = manualPolicy(mode, custom);
    return out;
}

/** Which images the Gallery server filters out for `(mode, custom)`. Matching keys list identical images. */
export function galleryListKey(mode, custom = CUSTOM_START) {
    if (mode === 'sfw') return 'sfw';
    const now = choicesOf(mode, custom);
    const hiddenRatings = customRatings.filter(rating => now[rating] === 'hide').join(',');
    return `${hiddenRatings}|h:${showsHiddenItems(mode, custom) ? 1 : 0}`;
}

export function mediaRef(src) {
    if (!src) return null;
    const url = new URL(src, location.href);
    if (url.origin !== location.origin) return null;
    const p = url.searchParams;
    const filename = p.get('filename');
    if (!filename) return null;
    const subfolder = p.get('subfolder') || '';
    if (url.pathname.endsWith('/anomalous/image')) {
        return { type: p.get('type') || 'checkpoints', path_idx: p.get('path_idx') || '0', filename, subfolder };
    }
    if (/\/anomalous\/output_(thumbnail|preview)$/.test(url.pathname)
        || (url.pathname.endsWith('/view') && p.get('type') === 'output')) {
        return { type: 'output', filename, subfolder };
    }
    return null;
}

export async function markRequest(body, read = false, signal) {
    const url = '/anomalous/media_marks' + (read ? '/read' : '');
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal });
    if (!response.ok) throw Error('Media marks failed');
    return response.json();
}
