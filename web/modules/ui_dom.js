export function el(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined && text !== null) element.textContent = String(text);
    return element;
}

export function button(className, label, onClick, title = '') {
    const element = el('button', className, label);
    element.type = 'button';
    if (title) element.title = title;
    if (typeof onClick === 'function') element.onclick = onClick;
    return element;
}

/** A button a screen reader calls by its `title`: an icon, or a word too short to say what it does. */
export function namedButton(className, label, onClick, title = '') {
    const element = button(className, label, onClick, title);
    if (title) element.setAttribute('aria-label', title);
    return element;
}

export function text(parent, tag, value, className = '') {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = value == null ? '' : String(value);
    parent.appendChild(element);
    return element;
}

/**
 * A one-line row of chips that shows as many as fit, never sliding or wrapping (the rest are reached
 * another way). Whenever `watch` (the row, whose width does not follow the chips) changes width, the
 * chips go back and the last ones come off until the rest fit; `before()` runs first (show what takes
 * room beside them), `after(shown, all)` after. Returns `strip`.
 */
export function fitChips(strip, watch, { before = () => {}, after = () => {} } = {}) {
    const items = [...strip.children];
    let width = -1;
    const fit = () => {
        if (!strip.isConnected) return;
        before();
        strip.replaceChildren(...items);
        let shown = items.length;
        while (shown > 1 && strip.scrollWidth > strip.clientWidth + 1) {
            strip.lastElementChild.remove();
            shown--;
        }
        after(shown, items.length);
    };
    requestAnimationFrame(fit);
    if (typeof ResizeObserver === 'function') {
        new ResizeObserver(([entry]) => {
            const now = Math.round(entry.contentRect.width);
            if (now !== width) {
                width = now;
                fit();
            }
        }).observe(watch);
    }
    return strip;
}

export async function jsonResponse(response, fallbackMessage) {
    let payload = {};
    try { payload = await response.json(); } catch { /* A server error may not be JSON. */ }
    if (!response.ok) throw new Error(payload.message || fallbackMessage);
    return payload;
}

/**
 * `parent` comes to show `fresh` on the elements it has. The browser sends no click to an element that left
 * the page during the press, and a redraw can come during one: ComfyUI's graphChanged at the mouseup, the
 * answer to a request, a run ending. A box being typed in would lose its digits. An element with a `data-key`
 * is kept only for the same key; with `data-fills` too it draws its own content and is left as it stands.
 * Handlers move over to the kept element, so they use the event's element, not the one made with them.
 */
export function settle(parent, fresh) {
    const there = [...parent.children];
    fresh.forEach((node, at) => {
        const old = there[at];
        if (!old) return void parent.append(node);
        if (old.tagName !== node.tagName || old.dataset.key !== node.dataset.key) return void old.replaceWith(node);
        if ('fills' in node.dataset) return;
        for (const name of old.getAttributeNames()) {
            if (!node.hasAttribute(name)) old.removeAttribute(name);
        }
        for (const { name, value } of node.attributes) {
            if (old.getAttribute(name) !== value) old.setAttribute(name, value);
        }
        old.onclick = node.onclick;
        old.onchange = node.onchange;
        if (node.tagName === 'INPUT') {
            if (old !== document.activeElement) old.value = node.value;
        } else if (!node.children.length && old.textContent !== node.textContent) old.textContent = node.textContent;
        settle(old, [...node.children]);
    });
    for (const extra of there.slice(fresh.length)) extra.remove();
}
