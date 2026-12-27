/**
 * A preview that floats by what the pointer rests on, or the keyboard stands on (WCAG 1.4.13: shown after a moment, stays
 * while the pointer is on it, Esc closes it, kept inside the window): one box on document.body for each kind of preview,
 * filled by whoever makes it (word packs, ui_pack_preview.js; a card the AI read, ui_card_seen.js).
 */
import { el } from './ui_dom.js';

const GAP = 8; // between the box and what it is about, and to the window's edge

/** `id`, `className`: the box's. Returns { bind(trigger, fill), hide() }; `fill(box)` puts the content in and returns false for nothing to show. */
export function hoverPreview({ id, className, showDelay = 180, hideDelay = 120 }) {
    let box = null;
    let active = null;
    let describedBefore = null;
    let showTimer = 0;
    let hideTimer = 0;
    let listening = false;

    function clearTimers() {
        clearTimeout(showTimer);
        clearTimeout(hideTimer);
        showTimer = hideTimer = 0;
    }

    function letGo() {
        if (!active) return;
        if (describedBefore) active.setAttribute('aria-describedby', describedBefore);
        else active.removeAttribute('aria-describedby');
        active = describedBefore = null;
    }

    function hide() {
        clearTimers();
        letGo();
        if (!box) return;
        box.hidden = true;
        box.replaceChildren();
    }

    function hideSoon() {
        clearTimers();
        hideTimer = setTimeout(hide, hideDelay);
    }

    function ready() {
        if (box?.isConnected) return box;
        box = el('div', className);
        box.id = id;
        box.setAttribute('role', 'tooltip');
        box.hidden = true;
        box.addEventListener('mouseenter', clearTimers);
        box.addEventListener('mouseleave', hideSoon);
        document.body.append(box);
        if (!listening) {
            listening = true;
            window.addEventListener('keydown', event => {
                if (event.key !== 'Escape' || !box || box.hidden) return;
                event.stopPropagation();
                hide();
            }, true);
            window.addEventListener('mouseover', event => { if (active && !active.isConnected && !box.contains(event.target)) hide(); }); // drawn anew under it: no mouseleave comes
            window.addEventListener('scroll', hide, true);
            window.addEventListener('resize', hide);
        }
        return box;
    }

    function place(anchor) {
        if (typeof anchor.getBoundingClientRect !== 'function') return;
        const rect = anchor.getBoundingClientRect();
        const width = box.offsetWidth || 240;
        const height = box.offsetHeight || 80;
        const wide = window.innerWidth || 1280;
        const high = window.innerHeight || 720;
        const above = rect.top - height - GAP;
        const below = rect.bottom + GAP;
        const top = above >= GAP ? above : (below + height <= high - GAP ? below : Math.max(GAP, high - height - GAP));
        box.style.left = `${Math.round(Math.min(Math.max(GAP, rect.left), Math.max(GAP, wide - width - GAP)))}px`;
        box.style.top = `${Math.round(top)}px`;
        box.dataset.side = above >= GAP ? 'top' : 'bottom';
    }

    function show(trigger, fill) {
        if (!trigger?.isConnected) return undefined;
        ready().replaceChildren();
        if (fill(box) === false) return hide();
        letGo();
        active = trigger;
        describedBefore = trigger.getAttribute('aria-describedby');
        trigger.setAttribute('aria-describedby', id);
        box.hidden = false;
        return place(trigger);
    }

    function bind(trigger, fill) {
        let pressed = false;
        const start = (delay) => {
            clearTimers();
            if (delay <= 0) show(trigger, fill);
            else showTimer = setTimeout(() => show(trigger, fill), delay);
        };
        trigger.addEventListener('pointerdown', () => { pressed = true; hide(); });
        trigger.addEventListener('pointerup', () => { pressed = false; });
        trigger.addEventListener('mouseenter', () => start(showDelay));
        trigger.addEventListener('mouseleave', () => { pressed = false; hideSoon(); });
        trigger.addEventListener('focus', () => { if (!pressed) start(0); });
        trigger.addEventListener('blur', () => { pressed = false; hideSoon(); });
        trigger.addEventListener('click', hide);
    }

    return { bind, hide, /** Placed anew once what came later is in it. */ settle: trigger => { if (active === trigger) place(trigger); } };
}
