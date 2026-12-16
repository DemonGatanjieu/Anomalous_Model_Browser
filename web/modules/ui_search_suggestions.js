/** A small themed list for local text suggestions. The input remains usable without Popover support. */
import { text } from './ui_dom.js';
import { createViewScope } from './ui_lifecycle.js';

let serial = 0;

export function searchSuggestions(input, values, { hash = false, signal } = {}) {
    if (!HTMLElement.prototype.showPopover) return () => {};
    let list, active = -1, scope;
    const id = 'amb-options-' + ++serial;
    input.autocomplete = 'off';
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    function close() {
        scope?.dispose();
        scope = null;
        list?.remove();
        list = null;
        active = -1;
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-controls');
        input.removeAttribute('aria-activedescendant');
    }
    function draw() {
        close();
        if (document.activeElement !== input || input.disabled || signal?.aborted) return;
        if (hash && !input.value.startsWith('#')) return;
        const parts = hash ? [input.value.slice(1)] : input.value.split(/[,，]/);
        const term = parts.pop().trim().toLowerCase();
        const prior = parts.map(v => v.trim()).filter(Boolean);
        const seen = new Set(prior.map(v => v.toLowerCase()));
        const options = [];
        for (const word of values()) {
            const key = word.toLowerCase();
            if (seen.has(key) || key === term || !key.includes(term)) continue;
            seen.add(key);
            options.push(word);
            if (options.length >= 80) break;
        }
        if (!options.length) return;
        const r = input.getBoundingClientRect();
        const dialog = input.closest('dialog');
        const bottom = dialog?.querySelector('.amb-gf-foot')?.getBoundingClientRect().top ?? innerHeight;
        const above = bottom - r.bottom < 215 && r.top > bottom - r.bottom;
        const room = (above ? r.top : bottom - r.bottom) - 14;
        if (room < 44) return;
        const width = Math.min(innerWidth - 20, Math.max(210, r.width));
        list = text(dialog || document.body, 'div', '', 'amb-suggestions');
        list.id = id;
        list.popover = 'manual';
        list.setAttribute('role', 'listbox');
        list.style.width = width + 'px';
        list.style.maxHeight = Math.min(205, room) + 'px';
        list.style.left = Math.max(10, Math.min(r.left, innerWidth - width - 10)) + 'px';
        list.style[above ? 'bottom' : 'top'] = (above ? innerHeight - r.top : r.bottom) + 5 + 'px';
        list.onmousedown = e => e.preventDefault();
        options.forEach((word, index) => {
            const option = text(list, 'div', hash ? '#' + word : word);
            option.setAttribute('role', 'option');
            option.id = id + '-' + index;
            option.title = word;
            option.onclick = () => {
                input.value = hash ? '#' + word : [...prior, word].join(', ');
                input.dispatchEvent(new Event('input', { bubbles: true }));
                close();
            };
        });
        list.showPopover();
        input.setAttribute('aria-controls', id);
        input.setAttribute('aria-expanded', 'true');
        scope = createViewScope();
        scope.listen(window, 'resize', close);
        scope.listen(document, 'scroll', e => { if (e.target !== list) close(); }, true);
    }
    input.addEventListener('input', draw);
    input.addEventListener('focus', draw);
    input.addEventListener('blur', close);
    signal?.addEventListener('abort', close, { once: true });
    input.addEventListener('keydown', e => {
        if (!list || e.isComposing) return;
        if (e.key === 'Escape') close();
        else if (e.key === 'Enter' && active >= 0) list.children[active].click();
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            const count = list.children.length;
            active = e.key === 'ArrowDown' ? (active + 1) % count : (active <= 0 ? count : active) - 1;
            Array.from(list.children).forEach((node, i) => node.setAttribute('aria-selected', String(i === active)));
            input.setAttribute('aria-activedescendant', list.children[active].id);
            list.children[active].scrollIntoView({ block: 'nearest' });
        } else return;
        e.preventDefault();
        e.stopImmediatePropagation();
    });
    return draw;
}
