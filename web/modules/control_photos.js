/**
 * The picture behind a pose, so the editor can lay it under the figure. Kept in this page's memory only: never in the
 * pose's file, its export or anything rendered, and gone when the page is.
 */
const KEEP = 24;
const photos = new Map();

function forget(id) {
    const gone = photos.get(id);
    photos.delete(id);
    if (gone?.url.startsWith('blob:') && ![...photos.values()].some(entry => entry.url === gone.url)) URL.revokeObjectURL(gone.url);
}

/** `url`: where the page shows it. `still`: one the user picked to pose after, not the one the pose was read from. */
export function rememberPhoto(id, url, { still = false } = {}) {
    if (photos.get(id)?.url !== url) forget(id);
    photos.delete(id);
    photos.set(id, { url, still });
    if (photos.size > KEEP) forget(photos.keys().next().value);
}
export const photoOf = id => photos.get(id) || null;
/** A copy of a pose has the same picture behind it. */
export function sharePhoto(from, to) {
    const entry = photos.get(from);
    if (entry && from !== to) rememberPhoto(to, entry.url, entry);
}
