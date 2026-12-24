/**
 * Markdown written by others, shown as page elements: headings, paragraphs, lists, tables, quotes, code, bold and links.
 * Everything goes in as text (never as HTML), a link only to http(s). `markdownBlocks` and `markdownSpans` read the text
 * (no page); `markdownView` draws it. What a word of code or a number stands for is the caller's to say.
 */
import { el } from './ui_dom.js';

const DEEPEST = 6; // lists and quotes inside one another; beyond that, plain text
const LONGEST = 8000; // characters of one paragraph read for bold, code and links
const FENCE = /^\s*(```|~~~)/;
const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const RULE = /^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;
const ITEM = /^(\s*)([-*+]|\d{1,3}[.)、])\s+(.*)$/;
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const SPAN = /(`+)([\s\S]+?)\1|\*\*([\s\S]+?)\*\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;

const indentOf = line => line.match(/^\s*/)[0].length;
/** Hard line breaks inside a paragraph are not breaks to the reader; between two Chinese characters not even a space. */
const joined = lines => lines.map(line => line.trim()).reduce((all, line) => all + (!all || /[\u3000-\u9fff\uff00-\uffef]$/.test(all) && /^[\u3000-\u9fff\uff00-\uffef]/.test(line) ? '' : ' ') + line, '');

/** A table row's cells; a "|" inside code or after a backslash is no border. */
function cells(line) {
    const found = [''];
    let code = false;
    const row = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
    for (let at = 0; at < row.length; at++) {
        if (row[at] === '\\' && row[at + 1] === '|') { found[found.length - 1] += '|'; at++; continue; }
        if (row[at] === '`') code = !code;
        if (row[at] === '|' && !code) found.push('');
        else found[found.length - 1] += row[at];
    }
    return found.map(cell => cell.trim());
}

/** `text` as blocks: {type: heading | text | list | table | quote | code | rule, …}. */
export function markdownBlocks(text, depth = 0) {
    const lines = text.split('\n'), found = [];
    let at = 0, plain = [];
    const flush = () => {
        if (plain.length) found.push({ type: 'text', text: joined(plain) });
        plain = [];
    };
    while (at < lines.length) {
        const line = lines[at];
        const fence = line.match(FENCE)?.[1], heading = line.match(HEADING), item = depth < DEEPEST && line.match(ITEM);
        if (fence) {
            flush();
            const code = [], pad = indentOf(line);
            for (at++; at < lines.length && !lines[at].trim().startsWith(fence); at++) code.push(lines[at].slice(Math.min(pad, indentOf(lines[at]))));
            at++;
            found.push({ type: 'code', text: code.join('\n') });
        } else if (!line.trim()) { flush(); at++; }
        else if (heading) { flush(); found.push({ type: 'heading', level: heading[1].length, text: heading[2] }); at++; }
        else if (RULE.test(line)) { flush(); found.push({ type: 'rule' }); at++; }
        else if (line.includes('|') && DIVIDER.test(lines[at + 1] || '') && lines[at + 1].includes('|')) {
            flush();
            const head = cells(line), rows = [];
            for (at += 2; at < lines.length && lines[at].includes('|') && lines[at].trim(); at++) rows.push(cells(lines[at]));
            found.push({ type: 'table', head, rows });
        } else if (depth < DEEPEST && /^\s*>/.test(line)) {
            flush();
            const quoted = [];
            for (; at < lines.length && /^\s*>/.test(lines[at]); at++) quoted.push(lines[at].replace(/^\s*> ?/, ''));
            found.push({ type: 'quote', blocks: markdownBlocks(quoted.join('\n'), depth + 1) });
        } else if (item) {
            flush();
            const pad = item[1].length, ordered = /\d/.test(item[2]), items = [];
            while (at < lines.length) {
                const next = lines[at].match(ITEM);
                if (next && next[1].length <= pad + 1 && /\d/.test(next[2]) === ordered && !RULE.test(lines[at])) { items.push([next[3].replace(/^\[ \] /, '\u2610 ').replace(/^\[x\] /i, '\u2611 ')]); at++; continue; }
                const blank = !lines[at].trim();
                const inside = blank ? at + 1 < lines.length && lines[at + 1].trim() && (indentOf(lines[at + 1]) > pad + 1
                    || (lines[at + 1].match(ITEM)?.[1].length <= pad + 1 && /\d/.test(lines[at + 1].match(ITEM)[2]) === ordered)) : indentOf(lines[at]) > pad;
                if (!inside) break;
                items.at(-1).push(lines[at].slice(Math.min(indentOf(lines[at]), pad + 2)));
                at++;
            }
            found.push({ type: 'list', ordered, start: ordered ? parseInt(item[2], 10) : 1, items: items.map(inner => markdownBlocks(inner.join('\n'), depth + 1)) });
        } else { plain.push(line); at++; }
    }
    flush();
    return found;
}

/** A line's parts: {type: text | code | bold | link, …}; bold has parts of its own. */
export function markdownSpans(text) {
    if (text.length > LONGEST) return [{ type: 'text', text }];
    const found = [];
    let from = 0;
    for (const match of text.matchAll(SPAN)) {
        if (match.index > from) found.push({ type: 'text', text: text.slice(from, match.index) });
        from = match.index + match[0].length;
        if (match[2] !== undefined) found.push({ type: 'code', text: match[2].trim() || match[2] });
        else if (match[3] !== undefined) found.push({ type: 'bold', spans: markdownSpans(match[3]) });
        else found.push({ type: 'link', text: match[4], href: match[5] });
    }
    if (from < text.length) found.push({ type: 'text', text: text.slice(from) });
    return found;
}

/** `text` drawn. `code(text)` and `words(text)` may give nodes of the caller's own for a word of code and for plain words, else null. */
export function markdownView(text, { code = () => null, words = () => null } = {}) {
    const drawn = (spans, into) => {
        for (const span of spans) {
            if (span.type === 'code') into.append(code(span.text) || el('code', '', span.text));
            else if (span.type === 'bold') into.append(drawn(span.spans, el('strong')));
            else if (span.type === 'link') into.append(link(span));
            else into.append(...(words(span.text) || [span.text]));
        }
        return into;
    };
    const line = (value, into) => drawn(markdownSpans(value), into);
    const link = span => Object.assign(el('a', '', span.text), { href: span.href, target: '_blank', rel: 'noopener noreferrer' });
    const block = (item) => {
        if (item.type === 'heading') return line(item.text, el(`h${Math.min(6, item.level + 2)}`));
        if (item.type === 'rule') return el('hr');
        if (item.type === 'code') return code(item.text, true) || el('pre', '', item.text);
        if (item.type === 'quote') { const node = el('blockquote'); node.append(...item.blocks.map(block)); return node; }
        if (item.type === 'list') {
            const list = el(item.ordered ? 'ol' : 'ul');
            if (item.start > 1) list.start = item.start;
            list.append(...item.items.map((inner) => { const node = el('li'); node.append(...inner.map(block)); return node; }));
            return list;
        }
        if (item.type === 'table') {
            const holder = el('div', 'anomalous-md-table'), table = el('table'), head = el('tr'), rows = el('tbody');
            head.append(...item.head.map(cell => line(cell, el('th'))));
            rows.append(...item.rows.map((row) => { const node = el('tr'); node.append(...row.map(cell => line(cell, el('td')))); return node; }));
            const top = el('thead');
            top.append(head);
            table.append(top, rows);
            holder.append(table);
            return holder;
        }
        return line(item.text, el('p'));
    };
    const root = el('div', 'anomalous-md');
    root.append(...markdownBlocks(text).map(block));
    return root;
}
