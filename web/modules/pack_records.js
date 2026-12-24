/**
 * The records of try-outs in a reference pack's chapter (ui_pack_reader.js): a long Markdown file cut at its headings
 * into one record each, so a person reads one at a time. A record's heading starts with its number ("G46 …") or says
 * it was tried; headings under it, deeper than its own, are part of it. No page, no server.
 */

const FENCE = /^\s*(```|~~~)/;
const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const NUMBER = /^([A-Z]{1,2}\d{1,3})(?![\dA-Za-z])[\s:：·]*/;
const TRIED = /实测|\btested\b/i;
// The brackets a heading ends with, one pair inside allowed: when and on which picture it was tried.
const LAST_BRACKETS = /\s*[（(]((?:[^（）()]|[（(][^（）()]*[）)])*)[）)]$/;

/** `text` cut at its headings: [{level, title, line, body}], what stands before the first one at level 0. */
export function sections(text) {
    const found = [{ level: 0, title: '', line: '', body: [] }];
    let fenced = '';
    for (const line of text.split('\n')) {
        const fence = line.match(FENCE)?.[1];
        if (fence && (!fenced || fence === fenced)) fenced = fenced ? '' : fence;
        const heading = !fenced && line.match(HEADING);
        if (heading) found.push({ level: heading[1].length, title: heading[2].replace(/\*\*|`/g, ''), line, body: [] });
        else found.at(-1).body.push(line);
    }
    return found;
}

/** The records in `chapter`'s `text`: [{chapter, id, number, name, when, heading, text}]. */
export function recordsOf(chapter, text) {
    const found = [];
    let level = 0; // of the record being read; 0 outside one
    for (const part of sections(text)) {
        const number = part.title.match(NUMBER)?.[1] || '';
        if (level && part.level > level && !number) {
            found.at(-1).lines.push(part.line, ...part.body);
            continue;
        }
        level = 0;
        if (part.level < 2 || !number && !TRIED.test(part.title)) continue;
        level = part.level;
        const brackets = part.title.match(LAST_BRACKETS);
        const when = brackets && (TRIED.test(brackets[1]) || /\d/.test(brackets[1])) ? brackets[1] : '';
        const name = (when ? part.title.slice(0, brackets.index) : part.title).replace(NUMBER, '');
        found.push({ chapter, id: `${chapter}#${found.length}`, number, name: name || part.title, when, heading: part.title, lines: [...part.body] });
    }
    return found.map(({ lines, ...record }) => ({ ...record, text: lines.join('\n').replace(/(?:\n\s*-{3,}\s*)+$/, '').trim() }));
}

/** `records` by number (G2 before G10, what was added to one after it), those without a number last. */
export function byNumber(records) {
    const order = ({ number, name }) => [number ? number.replace(/\d+/, '') : '\uffff', Number(number.replace(/\D+/, '')), /^补/.test(name) ? 1 : 0];
    return records.map(record => ({ record, order: order(record) }))
        .sort(({ order: a }, { order: b }) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1] || a[2] - b[2])).map(item => item.record);
}

/** Those of `items` in which every word of `query` is found; `textOf(item)`: where to look. */
export function matching(items, query, textOf) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? items.filter((item) => { const text = textOf(item).toLowerCase(); return words.every(word => text.includes(word)); }) : items;
}
