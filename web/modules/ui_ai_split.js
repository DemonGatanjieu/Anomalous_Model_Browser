/**
 * A list of names beside the one chosen (the AI page's ways and cards, ui_ai_blocks.js): the names stay quiet and
 * all that is known about one shows only for that one. Wide, the list is on the left and the chosen one on the
 * right; narrow, it opens under its name, pressed again it closes. Nothing here knows what the rows are.
 */

import { translate as t } from './locales.js';
import { el } from './ui_dom.js';

const NARROW = 620; // px of the part's own width, whatever the window's

/**
 * `groups`: [{title, action, fold: {name, open, toggled}, rows: [{key, name, note, off, faint, toggle, detail()}]}]:
 * `action` a button beside the title, `fold` a group that closes (`name`: its data-fold), `note` a word at the end of the
 * row, `faint` one that cannot be used yet, `toggle` its switch when switches show, `detail()` the nodes of the right
 * side. `chosen`: the key shown ("" none yet); `choose(key)`: another was pressed. Returns {node, dispose}.
 */
export function splitView({ groups, chosen, choose, label }) {
    const node = el('div', 'anomalous-ai-split');
    const list = el('nav', 'anomalous-ai-split-list');
    list.setAttribute('aria-label', label);
    const side = el('section', 'anomalous-ai-split-detail');
    side.id = 'anomalous-ai-split-detail';
    const rows = groups.flatMap(group => group.rows);
    const holders = new Map();
    let shown = rows.some(row => row.key === chosen) ? chosen : '';

    const show = () => {
        const narrow = node.classList.contains('is-narrow');
        const key = shown || (narrow ? '' : rows[0]?.key || '');
        const row = rows.find(item => item.key === key);
        for (const [name, holder] of holders) {
            const on = name === key;
            holder.classList.toggle('is-on', on);
            holder.firstChild.setAttribute('aria-expanded', String(on));
        }
        side.replaceChildren(...(row ? row.detail() : []));
        side.setAttribute('aria-label', row?.name || label);
        if (narrow && row) holders.get(key).after(side);
        else node.append(side);
        side.hidden = !row;
    };
    const press = (key) => {
        shown = shown === key && node.classList.contains('is-narrow') ? '' : key;
        choose(shown);
        show();
        if (shown && node.classList.contains('is-narrow')) side.scrollIntoView({ block: 'nearest' });
    };
    const line = (row) => {
        const holder = el('div', `anomalous-ai-split-row${row.off ? ' is-off' : ''}${row.faint ? ' is-faint' : ''}`);
        const open = el('button', 'anomalous-ai-split-name');
        open.type = 'button';
        open.dataset.key = row.key;
        open.setAttribute('aria-controls', side.id);
        if (row.icon) open.append(row.icon);
        open.append(el('span', 'anomalous-ai-split-label', row.name));
        if (row.note) open.append(el('small', '', row.note));
        open.onclick = () => press(row.key);
        holder.append(open);
        if (row.toggle) holder.append(row.toggle);
        holders.set(row.key, holder);
        return holder;
    };
    for (const group of groups) {
        const box = el(group.fold ? 'details' : 'div', 'anomalous-ai-split-group');
        if (group.fold) {
            box.dataset.fold = group.fold.name;
            box.open = group.fold.open || group.rows.some(row => row.key === shown);
            box.ontoggle = () => group.fold.toggled(box.open);
        }
        const title = el(group.fold ? 'summary' : 'h3', 'anomalous-ai-split-title', group.title);
        if (group.action) {
            const bar = el('div', 'anomalous-ai-split-titlebar');
            bar.append(title, group.action);
            box.append(bar);
        } else box.append(title);
        box.append(...group.rows.map(line));
        list.append(box);
    }
    list.onkeydown = (event) => {
        if (!['ArrowDown', 'ArrowUp'].includes(event.key) || !event.target.classList.contains('anomalous-ai-split-name')) return;
        const names = [...list.querySelectorAll('.anomalous-ai-split-name')].filter(name => name.checkVisibility());
        const next = names[names.indexOf(event.target) + (event.key === 'ArrowDown' ? 1 : -1)];
        if (!next) return;
        event.preventDefault();
        next.focus();
        if (!node.classList.contains('is-narrow')) press(next.dataset.key);
    };
    node.append(list, side);
    show();
    const watch = new ResizeObserver(([entry]) => {
        const narrow = entry.contentRect.width > 0 && entry.contentRect.width < NARROW;
        if (narrow === node.classList.contains('is-narrow')) return;
        node.classList.toggle('is-narrow', narrow);
        show();
    });
    watch.observe(node);
    return { node, dispose: () => watch.disconnect() };
}

/** The top of the right side: a soft icon or illustration, the name with a word over it, and what acts on it at the end. */
export function detailHead({ iconNode, artNode, over, name, actions = [] }) {
    const head = el('header', 'anomalous-ai-split-head');
    const badge = el('span', artNode ? 'anomalous-ai-split-art' : 'anomalous-ai-split-icon');
    badge.append(artNode || iconNode);
    const titles = el('div', 'anomalous-ai-split-titles');
    if (over && over !== name) titles.append(el('small', '', over));
    titles.append(el('h3', '', name));
    head.append(badge, titles, ...actions);
    return head;
}

/** Facts, a short label before each: [[label, words or a node], ...]; null when there is none. */
export function facts(pairs) {
    const known = pairs.filter(([, value]) => value);
    if (!known.length) return null;
    const list = el('dl', 'anomalous-ai-split-facts');
    for (const [name, value] of known) {
        const said = el('dd');
        said.append(value);
        list.append(el('dt', '', name), said);
    }
    return list;
}

/** A switch with its words before it: the right side has room to say whose it is. */
export function namedSwitch(toggle) {
    const node = el('label', 'anomalous-ai-split-switch');
    node.append(el('span', '', t('aiBlocksSwitchShort')), toggle);
    return node;
}
