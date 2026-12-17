/**
 * What you hid or blurred yourself (api/media_veils.py): single models and pictures, and every one
 * carrying a tag. The server keeps it and leaves hidden pictures out of the Gallery and the AI tools;
 * this page copy decides the models list and what a cover shows. One copy per page, refreshed after
 * each change here or in another tab.
 */
const news = new EventTarget();
let veils = { items: {}, tags: {} };
let reading = null;

export const tagKey = value => String(value).normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean).join(' ');
export const modelId = model => `${model.type}:${model.path_idx ?? 0}:${[model.subfolder, model.filename]
    .filter(Boolean).join('/').replace(/\\/g, '/')}`;
export const outputId = (subfolder, filename) => 'output:' + [subfolder, filename].filter(Boolean).join('/').replace(/\\/g, '/');
export const currentVeils = () => veils;
export const anyBlur = () => [veils.items, veils.tags].some(group => Object.values(group).includes('blur'));

async function call(route, body) {
    const response = await fetch('/anomalous/' + route, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!response.ok) throw Error(String(response.status));
    return (await response.json()).veils;
}

function take(next) {
    veils = next;
    news.dispatchEvent(new Event('change'));
}

/** The veils, read once per page (or again with `fresh`). A failed read keeps the last copy. */
export function loadVeils(fresh = false) {
    if (!reading || fresh) {
        reading = call('media_veils/read', {}).then(take, () => { reading = null; });
    }
    return reading.then(() => veils);
}

/** "hide", "blur" or "": hide wins over blur, as on the server. */
export function veilOf(id, tags = []) {
    const found = new Set([veils.items[id]]);
    for (const tag of tags || []) found.add(veils.tags[tagKey(tag)]);
    return found.has('hide') ? 'hide' : found.has('blur') ? 'blur' : '';
}

/** `patch`: {items: {id: "hide" | "blur" | null}, tags: {...}}. "" once saved, else the message key. */
export async function setVeils(patch) {
    try {
        take(await call('media_veils', { change: patch }));
        try { localStorage.setItem('amb-veil-update', String(Date.now())); } catch { /* this tab only */ }
        return '';
    } catch (error) {
        return error.message === '403' ? 'veilLocal' : 'veilFailed';
    }
}

/** A model's own veil, or one from its Civitai tags. */
export const modelVeil = model => veilOf(modelId(model), model?.metadata?.civitai_tags || []);

/** Marks `holder` (a card, a cover) so whatever cover shows inside it gets the model's veil. */
export function markModelVeil(holder, model) {
    const veil = modelVeil(model);
    if (veil) holder.dataset.ambVeil = veil;
    else delete holder.dataset.ambVeil;
}

export function onVeils(hear, signal) {
    news.addEventListener('change', hear, { signal });
}

globalThis.window?.addEventListener('storage', e => { if (e.key === 'amb-veil-update') void loadVeils(true); });
