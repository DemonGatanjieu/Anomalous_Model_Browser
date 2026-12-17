/** Media identity and screen policy. No AI task context or persistent unlocks. */
export const modes = ['all', 'blur', 'hide', 'sfw'];
export const ratings = ['safe', 'sensitive', 'adult', 'unknown'];
export const visibilityKey = 'anomalous_content_visibility';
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

/** "show", "blur" or "hide". `veil`: what you hid or blurred yourself (media_veils.js), whatever the
 * mode; a demo (sfw) never shows a blurred one, since nothing may be revealed there. */
export function policy(mode, rating, veil = '') {
    if (veil === 'hide') return 'hide';
    const state = mode === 'all' || rating === 'safe' ? 'show'
        : mode === 'sfw' || mode === 'hide' && rating === 'adult' ? 'hide'
            : rating === 'unknown' ? 'show' : 'blur';
    if (veil !== 'blur' || state !== 'show') return state;
    return mode === 'sfw' ? 'hide' : 'blur';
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
