/**
 * 「模糊」「隐藏」「不显示」 from a right-click: a model card, a Gallery picture, a tag (media_veils.js
 * keeps the list). Each change says what it did with an undo, and 「不显示」 also where to bring it
 * back. A demo offers none of it: nothing hidden may be brought back or changed there.
 */
import { translate as t } from './locales_gallery.js';
import { openActionMenu } from './action_menu.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { customChoice, setVisibility, visibility } from './ui_visibility.js';
import { manualPolicy } from './media_visibility.js';
import { currentVeils, normalizeScopedVeil, scopeVeils, setVeils, tagGroup, tagKey } from './media_veils.js';

const ICONS = { hide: '⊘', cover: '◐', blur: '◌', off: '↺' };
const isTagGroup = group => group === 'modelTags' || group === 'galleryTags' || group === 'tags';

function scopeOf(group, keys = []) {
    if (group === 'modelTags') return 'models';
    if (group === 'galleryTags') return 'gallery';
    return keys.some(key => String(key).startsWith('output:')) ? 'gallery' : 'models';
}

export function manageVeils(scope = 'gallery') {
    return import('./ui_content_rules.js').then(module => module.openRules({ scope, start: 'veil' }));
}

/** Veils `keys` of `group` with `value` (null takes it off), then says so, with an undo. */
export async function changeVeils(group, keys, value, name) {
    const store = currentVeils()[group] || {};
    const before = Object.fromEntries(keys.map(key => [key, store[key] || null]));
    const failed = await setVeils({ [group]: Object.fromEntries(keys.map(key => [key, value])) });
    if (failed) return void showWorkbenchToast(t(failed));
    const undo = { label: t('veilUndo'), run: () => void setVeils({ [group]: before }) };
    const offNow = Boolean(value) && manualPolicy(visibility(), customChoice()) === 'show';
    const message = offNow ? t('veilDoneOffHint', { name }) : t('veilDone_' + (value || 'off'), { name });
    const actions = offNow
        ? [undo, { label: t('veilSwitchStandard'), run: () => setVisibility('hide') }]
        : value === 'hide' ? [undo, { label: t('veilFind'), run: () => manageVeils(scopeOf(group, keys)) }] : undo;
    showWorkbenchToast(message, actions);
}

/**
 * Menu entries for one model or picture (`group` "items", `key` its id) or one tag (`modelTags` /
 * `galleryTags`), named `name` in the messages: the two other choices and 「恢复正常」, or all three; none in a demo.
 */
export function veilItems(group, key, name = key) {
    if (visibility() === 'sfw') return [];
    const tag = isTagGroup(group) ? 'Tag' : '';
    if (tag) key = tagKey(key);
    const scope = scopeOf(group, [key]);
    const now = normalizeScopedVeil((currentVeils()[group] || {})[key], scope);
    const item = veil => ({ icon: ICONS[veil || 'off'], label: t(`veil${tag}Menu_${veil || 'off'}`, { tag: name }),
        run: () => changeVeils(group, [key], veil, name) });
    const order = scopeVeils(scope).filter(veil => veil !== now);
    return [...order.map(item), ...(now ? [item(null)] : [])];
}

/**
 * Compact one-row visibility toggle for a right-click menu (Gallery: `blur`/`hide`; Models: `blur`/`cover`/`hide`),
 * with a quiet restore link when already veiled; clicking the active choice also restores it. Empty in a demo.
 */
export function veilSegment(group, key, name = key) {
    if (visibility() === 'sfw') return [];
    if (isTagGroup(group)) key = tagKey(key);
    const scope = scopeOf(group, [key]);
    const now = normalizeScopedVeil((currentVeils()[group] || {})[key], scope);
    const choices = scopeVeils(scope).map(veil => ({
        key: veil,
        label: t('veilMenu_' + veil),
        active: now === veil,
        title: now === veil ? t('veilMenu_off') : t('veilMenu_' + veil),
        run: () => changeVeils(group, [key], now === veil ? null : veil, name),
    }));
    const reset = now ? { label: t('veilMenu_off'), run: () => changeVeils(group, [key], null, name) } : null;
    return [{ type: 'segment', label: t('veilSection'), choices, reset }];
}

/** Right-click on a tag chip: hide or blur everything carrying the tag in `scope` ("models" | "gallery"). */
export function tagVeilMenu(chip, tag, scope = 'gallery') {
    chip.addEventListener('contextmenu', event => {
        const items = veilItems(tagGroup(scope), tag);
        if (!items.length) return;
        event.preventDefault();
        openActionMenu(event, items);
    });
}
