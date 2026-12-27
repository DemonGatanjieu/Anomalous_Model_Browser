/**
 * A small panel that floats next to the button that opened it, without moving anything around it.
 * Inside a modal <dialog> it goes on that dialog (the rest of the page is inert there), else on the
 * body; either way it is a manual popover, so it sits on the top layer above AMB's window. A click
 * outside, Esc (which goes no further), a resize, or its button scrolling out of sight closes it. One at a time; a second click
 * on the same button closes it.
 */
let current = null;

/** `a`: where the button is, or was before its page drew it anew. */
function place(pop, a, align = 'start') {
    const { width, height } = pop.getBoundingClientRect();
    let x = align === 'end' ? a.right - width : a.left;
    let y = a.bottom + 6;
    if (y + height > innerHeight - 8 && a.top - 6 - height >= 8) y = a.top - 6 - height;
    if (align === 'end') {
        if (x < 8 && a.left + width <= innerWidth - 8) x = a.left;
    } else if (x + width > innerWidth - 8) {
        x = a.right - width;
    }
    pop.style.left = Math.max(8, Math.min(x, innerWidth - width - 8)) + 'px';
    pop.style.top = Math.max(8, Math.min(y, innerHeight - height - 8)) + 'px';
}

/** `build(pop, close)` fills the panel. Returns close(), or null when this click closed it. */
export function openFloat(anchor, build, { className = '', role = 'dialog', label = '', align = 'start', onClose } = {}) {
    if (current?.anchor === anchor) {
        current.close();
        return null;
    }
    current?.close();
    const pop = document.createElement('div');
    pop.className = ('amb-float ' + className).trim();
    pop.popover = 'manual';
    pop.setAttribute('role', role);
    if (label) pop.setAttribute('aria-label', label);
    const host = anchor.closest('dialog[open]') || document.body;
    let spot = anchor.getBoundingClientRect();
    const where = () => (anchor.isConnected ? (spot = anchor.getBoundingClientRect()) : spot);
    const listeners = new AbortController();
    const { signal } = listeners;
    const close = (refocus = false) => {
        if (current?.pop !== pop) return;
        current = null;
        listeners.abort();
        pop.remove();
        anchor.removeAttribute('aria-expanded');
        if (refocus && anchor.isConnected) anchor.focus({ preventScroll: true });
        onClose?.();
    };
    current = { anchor, pop, close };
    build(pop, close);
    host.append(pop);
    pop.showPopover();
    place(pop, where(), align);
    anchor.setAttribute('aria-expanded', 'true');
    window.addEventListener('pointerdown', e => {
        if (!pop.contains(e.target) && !anchor.contains(e.target)) close();
    }, { capture: true, signal });
    window.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            e.stopPropagation();
            e.preventDefault();
            close(true);
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            const items = [...pop.querySelectorAll('button:not(:disabled)')];
            if (!items.length || !pop.contains(document.activeElement) && document.activeElement !== anchor) return;
            e.preventDefault();
            const at = items.indexOf(document.activeElement);
            const next = e.key === 'ArrowDown' ? at + 1 : (at < 0 ? items.length : at) - 1;
            items[(next + items.length) % items.length].focus();
        }
    }, { capture: true, signal });
    // A scroll around it (bringing the button into view, the list moving) keeps the panel at the button;
    // once the button has left the screen, the panel goes too.
    window.addEventListener('scroll', e => {
        if (pop.contains(e.target)) return;
        const a = anchor.getBoundingClientRect();
        if (!anchor.isConnected || a.bottom < 0 || a.top > innerHeight || !a.width) close();
        else place(pop, a, align);
    }, { capture: true, signal });
    window.addEventListener('resize', () => close(), { signal });
    // Content that arrives later (a word list read from disk) may push it past the window's edge.
    const grow = new ResizeObserver(() => place(pop, where(), align));
    grow.observe(pop);
    signal.addEventListener('abort', () => grow.disconnect(), { once: true });
    const first = pop.querySelector('input, [aria-checked="true"], button:not(:disabled)');
    if (first && !matchMedia('(pointer: coarse)').matches) first.focus({ preventScroll: true });
    return close;
}

/** A row of a floating menu: a mark (✓, a coloured dot …), words, an optional line under them saying
 * what the choice does, and what it does. */
export function floatRow(pop, { label, note = '', mark = '', level = '', checked = false, run, close }) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'amb-float-row';
    row.setAttribute('role', level ? 'menuitemradio' : 'menuitem');
    if (level) {
        row.dataset.level = level;
        row.setAttribute('aria-checked', String(checked));
    }
    const dot = document.createElement('span');
    dot.className = 'amb-float-mark';
    dot.textContent = mark;
    dot.setAttribute('aria-hidden', 'true');
    const words = document.createElement('span');
    words.textContent = label;
    if (note) {
        const name = document.createElement('span');
        name.textContent = label;
        const say = document.createElement('small');
        say.className = 'amb-float-note';
        say.textContent = note;
        words.replaceChildren(name, say);
    }
    row.append(dot, words);
    row.onclick = event => {
        close?.();
        run(event);
    };
    pop.append(row);
    return row;
}
