/** Media identity and screen policy. No AI task context or persistent unlocks. */
/** Off, light, standard, green (a demo: nothing may be revealed) and your own choice per rating. */
export const modes = ['all', 'blur', 'hide', 'sfw', 'custom'];
export const ratings = ['safe', 'sensitive', 'adult', 'unknown'];
export const visibilityKey = 'anomalous_content_visibility';
export const customKey = 'anomalous_content_custom';
/** What 「自定义」 decides, and what each rating gets there: show, blur or hide. */
export const customRatings = ['sensitive', 'adult', 'unknown'];
export const customChoices = ['show', 'blur', 'hide'];
const CUSTOM_START = { sensitive: 'blur', adult: 'hide', unknown: 'show' };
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
        for (const rating of customRatings) {
            if (customChoices.includes(saved?.[rating])) choices[rating] = saved[rating];
        }
    } catch { /* private window or a broken value */ }
    return choices;
}

/** "show", "blur" or "hide". `veil`: what you kept out of sight yourself (media_veils.js), whatever the
 * mode: "hide" and "cover" hide, "blur" blurs, and "gone" (the 「不显示」 view) blurs whatever the
 * rating; a demo (sfw) never shows a blurred one, since nothing may be revealed there. `custom`: the
 * choice per rating in 「自定义」; safe always shows. */
export function policy(mode, rating, veil = '', custom = CUSTOM_START) {
    if (veil === 'hide' || veil === 'cover') return 'hide';
    if (veil === 'gone') return mode === 'sfw' ? 'hide' : 'blur';
    const state = mode === 'all' || rating === 'safe' ? 'show'
        : mode === 'custom' ? custom[rating] || 'show'
            : mode === 'sfw' || mode === 'hide' && rating === 'adult' ? 'hide'
                : rating === 'unknown' ? 'show' : 'blur';
    if (veil !== 'blur' || state !== 'show') return state;
    return mode === 'sfw' ? 'hide' : 'blur';
}

/** What a level does to sensitive, R18+ and unrated media, as the three rows the shield shows. */
export function choicesOf(mode, custom = CUSTOM_START) {
    return Object.fromEntries(customRatings.map(rating => [rating, policy(mode, rating, '', custom)]));
}

/** Which images the Gallery server filters out for `(mode, custom)`. Matching keys list identical images. */
export function galleryListKey(mode, custom = CUSTOM_START) {
    if (mode === 'sfw') return 'sfw';
    const now = choicesOf(mode, custom);
    return customRatings.filter(rating => now[rating] === 'hide').join(',');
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
