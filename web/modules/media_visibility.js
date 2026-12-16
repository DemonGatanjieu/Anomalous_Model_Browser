/** Media identity and screen policy. No AI task context or persistent unlocks. */
export const modes = ['all', 'blur', 'hide', 'sfw'];
export const ratings = ['safe', 'sensitive', 'adult', 'unknown'];
export const visibilityKey = 'anomalous_content_visibility';
export const promptKey = 'anomalous_prompt_hint';

export function initialHints() {
    try { return localStorage.getItem(promptKey) === '1'; }
    catch { return false; }
}

// A hint affects the mask only. Unknown files never become SFW or R18+ from words.
export function screenRating(item) {
    if (!item?.stamp) return null;
    return item.rating === 'unknown' && item.promptHint === true ? 'hint' : item.rating;
}

export function initialMode() {
    try {
        const value = localStorage.getItem(visibilityKey);
        if (modes.includes(value)) return value;
    } catch { /* private window */ }
    return 'all';
}

export function policy(mode, rating) {
    if (mode === 'all' || rating === 'safe') return 'show';
    if (mode === 'sfw' || mode === 'hide' && rating === 'adult') return 'hide';
    return rating === 'unknown' ? 'show' : 'blur';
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
