/**
 * Saving a pose that was changed: one of the user's own takes the change, and its new name; anything else, or a copy, becomes a
 * new one of theirs. The server refuses a change to a pose changed elsewhere since (api/pose_presets.py save).
 */
import { resolveLocale, translate as t } from './locales.js';
import { portablePose } from './pose_exchange.js';
import { BLANK, kindOf, newPoseName, renderPose, savePose } from './pose_library.js';

const LONGEST = 60;
export const words = value => value?.[resolveLocale()] || value?.en || value?.zh || '';
/** Whether a save goes into the pose itself. */
export const isOwn = pose => Boolean(pose.revision && pose.id.startsWith('user:'));

/** `name`, numbered when one of `titles` is called that already: "挥手 2". */
export function freeTitle(name, titles) {
    const taken = new Set(titles), at = n => name.slice(0, LONGEST - 1 - String(n).length) + ' ' + n;
    if (!taken.has(name)) return name;
    let n = 2;
    while (taken.has(at(n))) n++;
    return at(n);
}

/** `pose` as `name` into the library: its entry there. `titles`: what the user's own are called. */
export async function keepPose({ pose, name }, { copy = false, titles = [] } = {}) {
    const typed = name.trim() !== words(pose.title);
    const wanted = (name.trim() || words(pose.title)).slice(0, LONGEST);
    if (isOwn(pose) && !copy) return savePose({ ...portablePose(pose), name: pose.id.slice(5), revision: pose.revision, ...(typed ? { title: { zh: wanted, en: wanted } } : {}) });
    const builtin = !typed && pose.category !== 'custom' && pose.id !== BLANK;
    const title = freeTitle(builtin ? (wanted + t('poseMineSuffix')).slice(0, LONGEST) : wanted, titles), kind = kindOf(pose.id);
    const what = pose.people ? portablePose(pose) : { type: 'input', image: (await renderPose({ id: pose.id, ...pose.view })).image, kind };
    return savePose({ name: newPoseName(kind), ...what, title: { zh: title, en: title }, ...(pose.veil ? { from: { id: pose.id } } : {}) });
}
