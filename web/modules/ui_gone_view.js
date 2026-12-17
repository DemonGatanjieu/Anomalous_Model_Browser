/**
 * The 「不显示 · N」 switch: on the Models page beside ⚙ (ui_model_type_tools.js) and in the Gallery's
 * bar (ui_gallery_tools.js). Pressed, the list holds only what you set to 「不显示」 (media_veils.js),
 * each covered by a blur its eye reveals (veil "gone", media_visibility.js); a right-click puts one
 * back. Shown only while there is any, and never in a demo.
 */
import { translate as t } from './locales_gallery.js';
import { visibility } from './ui_visibility.js';

/** `count` of them, `on` while the view is open; `toggle` opens or leaves it. Null when there is none. */
export function goneChip(count, on, toggle) {
    if (visibility() === 'sfw' || !count && !on) return null;
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'amb-gone-chip';
    chip.textContent = t('goneChip', { n: count });
    chip.title = t('goneTip');
    chip.setAttribute('aria-pressed', String(on));
    chip.onclick = toggle;
    return chip;
}
