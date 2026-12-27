/**
 * What the Models page's type bar has besides its types: 「管理分类」 at the end of 「其他」 opens Model
 * folders straight away (which types show and in what order; its Back comes here), and a chip's
 * right-click folds that type away as its switch there would (with 撤销 in the note) or opens the same page.
 */
import { translate as t } from './locales_gallery.js';
import { openActionMenu } from './action_menu.js';
import { setFolderShown } from './ui_folder_manager.js';
import { openSettingsPage } from './ui_settings_page.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { typeLabel } from './model_type_labels.js';

const manage = owner => openSettingsPage(owner, { view: 'folders' });

async function fold(owner, group) {
    const id = group.group_id || group.type;
    const name = typeLabel(group);
    try {
        if (!await setFolderShown(owner, id, false)) return void showWorkbenchToast(t('modelTypeFoldLast'));
        showWorkbenchToast(t('modelTypeFolded', { name }), {
            label: t('activityUndo'),
            run: () => setFolderShown(owner, id, true).catch(() => showWorkbenchToast(t('modelTypeFoldFailed'))),
        });
    } catch {
        showWorkbenchToast(t('modelTypeFoldFailed'));
    }
}

/** The options for renderTypeBar: the chips' menu, and the way to Model folders under 「其他」. */
export function typeBarTools(owner) {
    const folders = { icon: '⚙', label: t('modelTypesManage'), run: () => manage(owner) };
    const menu = (event, group) => openActionMenu(event, [
        { icon: '⌄', label: t('modelTypeFold'), run: () => fold(owner, group) },
        folders,
    ]);
    return { menu, more: [folders] };
}
