/**
 * Why a picture is blurred or hidden, told on its eye: the level and where it came from (your own
 * mark, Civitai, the word that matched, your own hide or blur), with 「改分级」 to change it right
 * there. Never in a demo (green), where nothing may be revealed or changed, and never part of an AI
 * task's context: the reason lives on the page only.
 */
import { translate as t } from './locales_gallery.js';

/** One plain line: "敏感 · 提示词里有「bikini」". `why` from the rating lookup, `veil` your own. */
export function reasonText(rating, why, veil) {
    if (veil) return t({ gone: 'why_veilGone', blur: 'why_veilBlur' }[veil] || 'why_veilHide');
    if (rating === 'unknown' || !rating) return t('why_unrated');
    const level = t('rate_' + rating);
    return why?.by ? `${level} · ${t('why_' + why.by, { level, word: why.word || '' })}` : level;
}

/** Shows `text` across the foot of `host` while the pointer or keyboard is on `control` or the tip,
 * only while the picture is covered: a click on the eye reveals it, and the tip goes.
 * `onEdit(button)` opens the rating menu; leave it out where the rating can't change. Returns remove(). */
export function attachReason(control, host, text, onEdit) {
    let tip = null;
    let timer = 0;
    const drop = () => {
        clearTimeout(timer);
        tip?.remove();
        tip = null;
    };
    const hide = () => {
        clearTimeout(timer);
        timer = setTimeout(drop, 180); // time to move the pointer onto 「改分级」
    };
    const show = () => {
        clearTimeout(timer);
        if (tip?.isConnected || control.getAttribute('aria-pressed') === 'true') return;
        tip = document.createElement('div');
        tip.className = 'amb-mask-why';
        tip.setAttribute('role', 'note');
        const line = document.createElement('span');
        line.textContent = text;
        tip.append(line);
        if (onEdit) {
            const edit = document.createElement('button');
            edit.type = 'button';
            edit.textContent = t('whyEdit');
            edit.onpointerdown = e => e.stopPropagation();
            edit.onclick = e => {
                e.preventDefault();
                e.stopPropagation();
                onEdit(edit);
            };
            tip.append(edit);
        }
        // The card under the tip opens on a click: keep clicks and drags here to the tip.
        tip.onclick = e => e.stopPropagation();
        tip.onpointerenter = show;
        tip.onpointerleave = hide;
        tip.addEventListener('focusin', show);
        tip.addEventListener('focusout', hide);
        host.append(tip);
    };
    control.addEventListener('pointerenter', show);
    control.addEventListener('pointerleave', hide);
    control.addEventListener('focus', show);
    control.addEventListener('blur', hide);
    control.addEventListener('click', drop);
    control.setAttribute('aria-description', text);
    return drop;
}
