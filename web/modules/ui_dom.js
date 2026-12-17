export function text(parent, tag, value, className = '') {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = value == null ? '' : String(value);
    parent.appendChild(element);
    return element;
}

/**
 * A strip of chips that slides sideways instead of wrapping (`overflow-x: auto` in its CSS): the wheel
 * slides it while there is more that way, and `data-more` says on which ends chips are cut off
 * (start, end or both), for a fade there. `keep`: an element of it scrolled into view.
 */
export function slideStrip(strip, keep = null) {
    const mark = () => {
        const end = strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1;
        const start = strip.scrollLeft > 1;
        if (start || end) strip.dataset.more = start && end ? 'both' : start ? 'start' : 'end';
        else delete strip.dataset.more;
    };
    strip.addEventListener('wheel', (event) => {
        const step = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? 0 : event.deltaY;
        const room = step > 0 ? strip.scrollWidth - strip.clientWidth - strip.scrollLeft : strip.scrollLeft;
        if (!step || room <= 1) return; // the page scrolls on
        event.preventDefault();
        strip.scrollLeft += step;
    }, { passive: false });
    strip.addEventListener('scroll', mark, { passive: true });
    if (typeof ResizeObserver === 'function') new ResizeObserver(mark).observe(strip);
    requestAnimationFrame(() => {
        if (keep?.isConnected) {
            const over = keep.getBoundingClientRect().right - strip.getBoundingClientRect().right;
            if (over > 0) strip.scrollLeft += over + 24;
        }
        mark();
    });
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
