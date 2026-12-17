/**
 * The Gallery bar's buttons share one look: a small line icon and a short word, in two groups,
 * picking pictures (Kept, 「筛选」) and acting on them (compare, 「多选」), split by a thin line.
 * The word lives in its own span, so a language switch keeps the icon.
 */
const paths = {
    star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.9Z"/>',
    filter: '<path d="M4 6.5h16M7 12h10M10 17.5h4"/>',
    compare: '<path d="M4 8h15m-3.5-3.5L19 8l-3.5 3.5M20 16H5m3.5-3.5L5 16l3.5 3.5"/>',
    select: '<rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
};

export function dress(node, icon, label) {
    node.classList.add('amb-bar-btn');
    node.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"'
        + ` stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[icon]}</svg>`;
    const word = document.createElement('span');
    word.className = 'amb-bar-label';
    node.append(word);
    relabel(node, label);
    return node;
}

/** A new word (and, for 「筛选」, how many conditions are on: none hides the number). */
export function relabel(node, label, count = 0) {
    node.querySelector('.amb-bar-label').textContent = label;
    let badge = node.querySelector('.amb-bar-count');
    if (!count) return void badge?.remove();
    if (!badge) {
        badge = document.createElement('b');
        badge.className = 'amb-bar-count';
        node.append(badge);
    }
    badge.textContent = String(count);
}

export function barSeparator() {
    const line = document.createElement('span');
    line.className = 'amb-bar-sep';
    line.setAttribute('aria-hidden', 'true');
    return line;
}
