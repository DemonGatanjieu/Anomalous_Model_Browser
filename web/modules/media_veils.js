/**
 * What you kept out of sight yourself (api/media_veils.py): single models and pictures, and every one
 * carrying a tag. "hide" is 「不显示」 (out of every list and picker; only its own view and the current
 * node show it, covered), "cover" is 「隐藏」 (the picture hidden as the shield hides one, the model
 * usable), "blur" blurs. The server leaves 「不显示」 pictures out of the Gallery and the AI tools; this
 * page copy decides the models list and what a cover shows. One copy per page, refreshed after each
 * change here or in another tab.
 */
const news = new EventTarget();
let veils = { items: {}, modelTags: {}, galleryTags: {} };
let reading = null;
let loaded = false;

export const tagKey = value => String(value).normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean).join(' ');
export const tagGroup = scope => (scope === 'models' ? 'modelTags' : 'galleryTags');
export const VEILS = ['hide', 'cover', 'blur']; // strongest first
export const scopeVeils = scope => (scope === 'gallery' ? ['blur', 'hide'] : ['blur', 'cover', 'hide']);
export const normalizeScopedVeil = (veil, scope) => (scope === 'gallery' && veil === 'cover' ? 'hide' : veil || '');
export const modelId = model => `${model.type}:${model.path_idx ?? 0}:${[model.subfolder, model.filename]
    .filter(Boolean).join('/').replace(/\\/g, '/').replace(/^\/+/, '')}`;
export const outputId = (subfolder, filename) => 'output:' + [subfolder, filename].filter(Boolean).join('/').replace(/\\/g, '/');
export const currentVeils = () => veils;
/** Anything set by hand: even 「关闭」 must look at pictures then (blurred, hidden, or shown covered). */
export const anyVeil = () => [veils.items, veils.modelTags, veils.galleryTags].some(group => Object.keys(group).length > 0);
export const hasHiddenModels = () => Object.entries(veils.items).some(([id, value]) => value === 'hide' && !id.startsWith('output:'))
    || Object.values(veils.modelTags || {}).some(value => value === 'hide');

function normalize(next) {
    const legacy = next?.tags && typeof next.tags === 'object' ? next.tags : {};
    return {
        items: next?.items && typeof next.items === 'object' ? next.items : {},
        modelTags: next?.modelTags && typeof next.modelTags === 'object' ? next.modelTags : { ...legacy },
        galleryTags: next?.galleryTags && typeof next.galleryTags === 'object' ? next.galleryTags : { ...legacy },
    };
}

async function call(route, body) {
    const response = await fetch('/anomalous/' + route, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!response.ok) throw Error(String(response.status));
    return (await response.json()).veils;
}

function sameMap(a, b) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) if ((a[key] || '') !== (b[key] || '')) return false;
    return true;
}

const sameVeils = (a, b) => sameMap(a.items, b.items) && sameMap(a.modelTags, b.modelTags) && sameMap(a.galleryTags, b.galleryTags);

function blurDiff(prev, next) {
    if (!sameMap(prev.modelTags, next.modelTags) || !sameMap(prev.galleryTags, next.galleryTags)) {
        return { inPlace: false, changedIds: [] };
    }
    const changedIds = [];
    let blurOnly = true;
    for (const key of new Set([...Object.keys(prev.items), ...Object.keys(next.items)])) {
        const before = prev.items[key] || '';
        const after = next.items[key] || '';
        if (before === after) continue;
        changedIds.push(key);
        if ((before !== '' && before !== 'blur') || (after !== '' && after !== 'blur')) blurOnly = false;
    }
    return { inPlace: blurOnly && changedIds.length > 0, changedIds };
}

function take(next, { initial = false } = {}) {
    const prev = veils;
    const normalized = normalize(next);
    const changed = !sameVeils(prev, normalized);
    veils = normalized;
    loaded = true;
    if (!changed) return;
    const { inPlace, changedIds } = initial ? { inPlace: false, changedIds: [] } : blurDiff(prev, veils);
    news.dispatchEvent(new CustomEvent('change', { detail: { inPlace, changedIds } }));
}

/** The veils, read once per page (or again with `fresh`). A failed read keeps the last copy. */
export function loadVeils(fresh = false) {
    if (!reading || fresh) {
        reading = call('media_veils/read', {}).then(next => take(next, { initial: !loaded }), () => { reading = null; });
    }
    return reading.then(() => veils);
}

/** "hide", "cover", "blur" or "": the strongest, as on the server (gallery "cover" normalizes to "hide"). */
export function veilOf(id, tags = [], scope = '') {
    const found = new Set([veils.items[id]]);
    const resolvedScope = scope || (String(id).startsWith('output:') ? 'gallery' : 'models');
    const bucket = veils[tagGroup(resolvedScope)] || {};
    for (const tag of tags || []) found.add(bucket[tagKey(tag)]);
    return normalizeScopedVeil(VEILS.find(veil => found.has(veil)) || '', resolvedScope);
}

/** `patch`: {items, modelTags, galleryTags}. "" once saved, else the message key. */
export async function setVeils(patch) {
    try {
        take(await call('media_veils', { change: patch }));
        try { localStorage.setItem('amb-veil-update', String(Date.now())); } catch { /* this tab only */ }
        return '';
    } catch (error) {
        return error.message === '403' ? 'veilLocal' : 'veilFailed';
    }
}

/** A model's own veil, or one from its Civitai tags; a list that gives `veil` (the server read the tags) counts too. */
export function modelVeil(model) {
    const found = new Set([veilOf(modelId(model), model?.metadata?.civitai_tags || [], 'models'), model?.veil]);
    return VEILS.find(veil => found.has(veil)) || '';
}

/** Lists that offer models leave out 「不显示」 ones; `keep` (the one in use) or `includeHidden` (Row 4 UI-only) keeps it. */
export const offered = (model, keep = false, includeHidden = false) => keep || includeHidden || modelVeil(model) !== 'hide';

/** Marks `holder` (a card, a cover) so whatever cover shows inside it gets the model's veil. */
export function markModelVeil(holder, model) {
    const veil = modelVeil(model);
    if (veil) holder.dataset.ambVeil = veil;
    else delete holder.dataset.ambVeil;
}

export function onVeils(hear, signal) {
    news.addEventListener('change', hear, { signal });
}

globalThis.window?.addEventListener('storage', e => { if (e?.key === 'amb-veil-update') void loadVeils(true); });
