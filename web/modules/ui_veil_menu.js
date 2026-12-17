/**
 * Hide or blur from a right-click: a model card, a Gallery picture, a tag (media_veils.js keeps the
 * list). Each change says what it did with an undo, and a hide also where to bring it back. A demo
 * offers none of it: nothing hidden may be brought back or changed there.
 */
import { translate as t } from './locales_gallery.js';
import { openActionMenu } from './action_menu.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { visibility } from './ui_visibility.js';
import { currentVeils, setVeils, tagKey } from './media_veils.js';

export function manageVeils() {
    return import('./ui_content_rules.js').then(module => module.openRules({ start: 'veil' }));
}

/** Veils `keys` of `group` with `value` (null takes it off), then says so, with an undo. */
export async function changeVeils(group, keys, value, name) {
    const before = Object.fromEntries(keys.map(key => [key, currentVeils()[group][key] || null]));
    const failed = await setVeils({ [group]: Object.fromEntries(keys.map(key => [key, value])) });
    if (failed) return void showWorkbenchToast(t(failed));
    const undo = { label: t('veilUndo'), run: () => void setVeils({ [group]: before }) };
    showWorkbenchToast(t('veilDone_' + (value || 'off'), { name }),
        value === 'hide' ? [undo, { label: t('veilFind'), run: manageVeils }] : undo);
}

/**
 * Menu entries for one model or picture (`group` "items", `key` its id) or one tag ("tags"), named
 * `name` in the messages; none in a demo.
 */
export function veilItems(group, key, name = key) {
    if (visibility() === 'sfw') return [];
    if (group === 'tags') key = tagKey(key);
    const now = currentVeils()[group][key] || '';
    const tag = group === 'tags' ? 'Tag' : '';
    const item = (veil, label) => ({ icon: veil === 'hide' ? '⊘' : veil === 'blur' ? '◌' : '↺',
        label: t(`veil${tag}Menu_${label}`, { tag: name }), run: () => changeVeils(group, [key], veil, name) });
    if (now === 'hide') return [item(null, 'unhide')];
    return [item('hide', 'hide'), now === 'blur' ? item(null, 'unblur') : item('blur', 'blur')];
}

/** Right-click on a tag chip: hide or blur everything carrying the tag. */
export function tagVeilMenu(chip, tag) {
    chip.addEventListener('contextmenu', event => {
        const items = veilItems('tags', tag);
        if (!items.length) return;
        event.preventDefault();
        openActionMenu(event, items);
    });
}
