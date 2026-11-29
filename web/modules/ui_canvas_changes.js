/**
 * Shared read-only activity receipt (the AI workbench and the activity page): recorded
 * before/after values, never a live graph guess. A prompt written as tags shows what changed
 * first: the tags taken out (red, struck) and put in (green), with their meaning on request
 * (prompt_gloss.js, the translation service), then both texts with those tags marked. Other
 * text shows the part that differs marked in both; a value cut short in the log loses its cut
 * tag at either end, so a half tag is never called changed. Numbers show whole (never marked digit by
 * digit), with a word when a size grew big. A node added that is not an everyday one says in plain words
 * what it does (node_guide.js) and, given `bypass`, offers to bypass it on the canvas to compare.
 * Kept quiet: everyday nodes added are one line ("Added 7 everyday nodes: …"), names show without their
 * "#id" (the tooltip keeps it), a link says which input now comes from which node in words, and "Find on
 * canvas" shows on a row under the pointer or the keyboard.
 */
import { translate as t } from './locales.js';
import { changeLine } from './activity_log.js';
import { textDifference } from './param_compare.js';
import { promptTagsOf } from './prompt_tags.js';
import { fetchGlosses, glossOf, pageGlossLang } from './prompt_gloss.js';
import { bothNumbers, nodeGuide, sizeNotes } from './node_guide.js';

const CUT = '…';

function el(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(className, label, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

/** A logged value without the tag its cut ends broke in half. */
function whole(text) {
    let value = String(text ?? '');
    if (value.startsWith(CUT)) value = value.slice(value.search(/[,，]/) + 1 || value.length);
    if (value.endsWith(CUT)) value = value.slice(0, Math.max(0, value.search(/[,，][^,，]*$/)));
    return value;
}

/** Taken-out and put-in tags as chips, each with its meaning once asked for. */
function tagChips(diff) {
    const box = el('div', 'anomalous-canvas-tags');
    const chips = [];
    for (const [kind, tags] of [['out', diff.onlyA], ['in', diff.onlyB]]) {
        if (!tags.length) continue;
        const line = el('div', `anomalous-canvas-tags-line is-${kind}`);
        line.append(el('span', 'anomalous-canvas-tags-label', t(kind === 'out' ? 'aiTagsOut' : 'aiTagsIn', { count: tags.length })));
        for (const tag of tags) {
            const chip = el('span', `anomalous-canvas-tag is-${kind}`);
            chip.append(el('span', 'anomalous-canvas-tag-text', tag));
            chips.push([chip, tag]);
            line.append(chip);
        }
        box.append(line);
    }
    const lang = pageGlossLang();
    if (lang) {
        const show = () => chips.forEach(([chip, tag]) => {
            const meaning = glossOf(tag, lang);
            if (!meaning || chip.querySelector('.anomalous-canvas-tag-gloss')) return;
            chip.append(el('span', 'anomalous-canvas-tag-gloss', meaning));
        });
        const ask = button('anomalous-ai-link anomalous-canvas-tags-gloss', t('aiTagsMeaning'), async () => {
            ask.disabled = true;
            ask.textContent = t('aiTagsMeaningLoading');
            const ok = await fetchGlosses(chips.map(([, tag]) => tag), lang);
            show();
            if (ok) ask.remove();
            else {
                ask.disabled = false;
                ask.textContent = t('aiTagsMeaningFailed');
            }
        });
        box.append(ask);
        show(); // meanings asked for before in this session show at once
    }
    return box;
}

/** One side's text with the tags only it has marked. */
function markedTags(text, only, kind) {
    const marked = new Set(only);
    const box = el('div', 'anomalous-canvas-change-text');
    const tags = promptTagsOf(text);
    tags.forEach((tag, index) => {
        box.append(el('span', marked.has(tag) ? `anomalous-canvas-mark is-${kind}` : 'anomalous-canvas-same', tag));
        if (index < tags.length - 1) box.append(document.createTextNode(', '));
    });
    return box;
}

/** One side's text with the part that differs marked (context around it as it was logged). */
function markedPart(diff, side) {
    const box = el('div', 'anomalous-canvas-change-text');
    const part = side === 'before' ? diff.aPart : diff.bPart;
    box.append(document.createTextNode(diff.before));
    if (part) box.append(el('span', `anomalous-canvas-mark is-${side === 'before' ? 'out' : 'in'}`, part));
    box.append(document.createTextNode(diff.after));
    return box;
}

function values(change, diff) {
    const box = el('div', 'anomalous-canvas-change-values');
    for (const side of ['before', 'after']) {
        const cell = el('div', `anomalous-canvas-change-value is-${side}`);
        let text;
        if (!change[side]) text = el('div', 'anomalous-canvas-change-text', t('activityEmptyValue'));
        else if (diff?.tags) text = markedTags(whole(change[side]), side === 'before' ? diff.onlyA : diff.onlyB, side === 'before' ? 'out' : 'in');
        else if (diff) text = markedPart(diff, side);
        else text = el('div', 'anomalous-canvas-change-text', change[side]);
        cell.append(el('span', 'anomalous-canvas-change-label', t(side === 'before' ? 'aiChangeBefore' : 'aiChangeAfter')), text);
        box.append(cell);
    }
    return box;
}

/**
 * The plain words for a node added, and with `bypass` ({state(change): true/false, null when the node is not on
 * the canvas shown; toggle(change): its new state or null}) a button that bypasses it to compare, or brings it back.
 */
function nodeWords(change, bypass) {
    const guide = nodeGuide(change.type);
    if (!guide) return null;
    const box = el('div', `anomalous-canvas-node-guide${guide.known ? '' : ' is-unknown'}`);
    box.append(el('div', 'anomalous-canvas-node-guide-text', guide.text));
    const state = guide.tune && bypass ? bypass.state(change) : null;
    if (typeof state === 'boolean') {
        const toggle = button('anomalous-ai-link anomalous-canvas-bypass', '', () => {
            const now = bypass.toggle(change);
            if (typeof now === 'boolean') paint(now);
        });
        const paint = (on) => {
            toggle.textContent = t(on ? 'nodeGuideRestore' : 'nodeGuideBypass');
            toggle.setAttribute('aria-pressed', String(on));
            box.classList.toggle('is-bypassed', on);
        };
        toggle.title = t('nodeGuideBypassHint');
        paint(state);
        box.append(toggle);
    }
    return box;
}

/** A node's name as logged without its "#id" and output type ("KSampler #5", "Loader #1 · MODEL" → "KSampler", "Loader"). */
const plainName = text => String(text ?? '').replace(/\s·\s[A-Z_]+$/, '').replace(/\s#[^#\s]+$/, '');

/** A change that is not a setting's new value, in words: a link by its input, a node added or removed. */
function plainLine(change) {
    if (change.kind === 'wired') {
        const [before, after] = [plainName(change.before), plainName(change.after)];
        const key = !after ? 'aiChangeWiredCut' : before ? 'aiChangeWiredNow' : 'aiChangeWiredNew';
        return t(key, { input: change.widget, before, after });
    }
    if (change.kind === 'added') return t('aiChangeAddedShort');
    if (change.kind === 'removed') return t('aiChangeRemovedShort');
    return changeLine(change);
}

/** Everyday nodes added, in one line: their names, a count beside one added more than once. */
function everydayLine(changes) {
    const counts = new Map();
    for (const change of changes) counts.set(plainName(change.node), (counts.get(plainName(change.node)) || 0) + 1);
    const names = [...counts].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(t('listSeparator'));
    return el('div', 'anomalous-canvas-change-everyday', t('aiChangeEveryday', { count: changes.length, names }));
}

function changeRow(change, locate, bypass, sizes) {
    const row = el('div', `anomalous-canvas-change is-${change.kind}`);
    const head = el('div', 'anomalous-canvas-change-head');
    const name = el('span', 'anomalous-canvas-change-node', plainName(change.node));
    name.title = change.node;
    head.append(name);
    if (change.widget) head.append(el('span', 'anomalous-canvas-change-widget', change.widget));
    if (locate && change.kind !== 'removed') head.append(button('anomalous-ai-link', t('activityLocate'), () => locate(change)));
    row.append(head);
    if (change.kind !== 'changed') {
        row.append(el('div', 'anomalous-canvas-change-description', plainLine(change)));
        const words = change.kind === 'added' ? nodeWords(change, bypass) : null;
        if (words) row.append(words);
        return row;
    }
    const before = String(change.before ?? '');
    const after = String(change.after ?? '');
    const diff = before && after && !bothNumbers(change) ? textDifference(whole(before), whole(after)) : null;
    if (diff?.tags) {
        // A prompt: what changed comes first; both texts, marked, under it.
        row.append(tagChips(diff));
        const full = el('details', 'anomalous-canvas-change-full');
        full.append(el('summary', '', t('aiChangeFullText')));
        full.addEventListener('toggle', () => {
            if (full.open && full.children.length === 1) full.append(values(change, diff));
        });
        row.append(full);
    } else {
        row.append(values(change, diff && (diff.aPart || diff.bPart) ? diff : null));
        const size = sizes?.get(change);
        if (size) row.append(el('div', 'anomalous-canvas-node-guide is-size', size));
    }
    return row;
}

export function canvasChanges(entry, { locate = null, bypass = null } = {}) {
    const box = el('div', 'anomalous-canvas-changes');
    const changes = (entry?.detail?.changes || []).filter(change => change.kind !== 'opened');
    if (!changes.length) {
        box.append(el('div', 'anomalous-canvas-change-note', t('aiChangesUnavailable')));
        return box;
    }
    box.append(el('div', 'anomalous-canvas-changes-title', t('aiCanvasReceipt', { count: entry.detail.total || changes.length })));
    const sizes = sizeNotes(changes);
    // Two or more everyday nodes added (a new picture's loader, prompts, sampler…) say so in one line; the rest get rows.
    const everyday = changes.filter(change => change.kind === 'added' && !nodeGuide(change.type));
    const rows = everyday.length > 1 ? changes.filter(change => !everyday.includes(change)) : changes;
    box.append(...rows.slice(0, 3).map(change => changeRow(change, locate, bypass, sizes)));
    if (rows.length > 3) {
        const more = el('details', 'anomalous-canvas-change-more');
        more.append(el('summary', '', t('aiMoreChanges', { count: rows.length - 3 })));
        more.addEventListener('toggle', () => {
            if (more.open && more.children.length === 1) more.append(...rows.slice(3).map(change => changeRow(change, locate, bypass, sizes)));
        });
        box.append(more);
    }
    if (everyday.length > 1) box.append(everydayLine(everyday));
    if (entry.detail.total > changes.length) box.append(el('div', 'anomalous-canvas-change-note', t('activityMore', { count: entry.detail.total - changes.length })));
    if (changes.some(change => String(change.before ?? '').includes(CUT) || String(change.after ?? '').includes(CUT))) {
        box.append(el('div', 'anomalous-canvas-change-note', t('aiChangeExcerpt')));
    }
    return box;
}
