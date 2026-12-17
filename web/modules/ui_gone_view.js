/**
 * The 「不显示」 view: the Models page (ui_grid.js) and the Gallery (ui_gallery_tools.js) each say how
 * many they hold that you set to 「不显示」 (media_veils.js), whether only those are listed, and how to
 * switch. Its entry sits in the shield card's corner (ui_shield_panel.js) for the page in front; while
 * it is on, the shield carries a dot (ui_visibility.js) and the list holds only those, each covered by
 * a blur its eye reveals (veil "gone", media_visibility.js); a right-click puts one back. Pressing the
 * entry again goes back. Never in a demo.
 */
import { translate as t } from './locales_gallery.js';
import { visibility } from './ui_visibility.js';

const sources = {};

/** `page` ("models", "gallery"): `{count, on, toggle}`. The shield is told at once. */
export function setGone(owner, page, source) {
    sources[page] = source;
    owner.goneView = which => sources[which];
    owner.refreshShield?.();
}

/** The corner entry of the shield's card for the page in front; null when there is nothing to see. */
export function goneEntry(owner, close) {
    const source = sources[owner.currentShellPage?.()];
    if (visibility() === 'sfw' || !source || !source.count && !source.on) return null;
    const entry = document.createElement('button');
    entry.type = 'button';
    entry.className = 'amb-shield-gone';
    entry.textContent = t(source.on ? 'goneBack' : 'goneChip', { n: source.count });
    entry.title = t(source.on ? 'goneBackTip' : 'goneTip');
    entry.setAttribute('aria-pressed', String(source.on));
    entry.onclick = () => {
        close();
        source.toggle();
    };
    return entry;
}
