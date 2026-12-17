/**
 * What the Models page's type bar has besides its chips: ⚙ at its end opens Model folders straight away
 * (which types show and in what order; its Back comes here), and a chip's right-click folds that type
 * away as its switch there would (with 撤销 in the note) or opens the same page. Before ⚙, while there
 * is any, 「不显示 · N」 (ui_gone_view.js).
 */
import { translate as t } from './locales_gallery.js';
import { openActionMenu } from './action_menu.js';
import { scanIcon } from './scan_icons.js';
import { setFolderShown } from './ui_folder_manager.js';
import { openSettingsPage } from './ui_settings_page.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { typeLabel } from './model_type_labels.js';
import { goneChip } from './ui_gone_view.js';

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

/** The options for renderTypeBar: the chips' menu and ⚙ after them. */
export function typeBarTools(owner) {
    const gear = document.createElement('button');
    gear.type = 'button';
    gear.className = 'anomalous-model-icon-btn anomalous-model-types-manage';
    gear.title = t('modelTypesManageTip');
    gear.setAttribute('aria-label', t('modelTypesManage'));
    gear.append(scanIcon('tune'));
    gear.onclick = () => manage(owner);
    const menu = (event, group) => openActionMenu(event, [
        { icon: '⌄', label: t('modelTypeFold'), run: () => fold(owner, group) },
        { icon: '⚙', label: t('modelTypesManage'), run: () => manage(owner) },
    ]);
    const gone = goneChip(owner.goneCount || 0, !!owner.modelGone, () => {
        owner.modelGone = !owner.modelGone;
        void owner.loadModels();
    });
    return { menu, tail: gone ? [gone, gear] : [gear] };
}
