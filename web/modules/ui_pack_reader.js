/**
 * A reference pack opened for a person to read (from its side on the AI page, ui_ai_cards.js): the AI gets these texts a
 * chapter at a time, here they are in a window of their own. A pack whose list entry names its records of try-outs shows
 * those first, one at a time (pack_records.js), found by a word or by what went wrong; the other tab has every chapter.
 * An English sentence in a text is copied with one press, to be tried in the user's own prompt, and a record can be handed
 * to the AI to try (a task, ui_ai_handoff.js). Read when the window opens (GET /anomalous/skill_packs/read) and gone
 * with it; only which page was open last is remembered, until the page is reloaded.
 */
import { translate as t } from './locales_cards.js';
import { markdownView } from './markdown_view.js';
import { byNumber, matching, recordsOf } from './pack_records.js';
import { aiWindow } from './ui_ai_connect.js';
import { startTask } from './ui_ai_handoff.js';
import { icon } from './ui_ai_icons.js';
import { anomalousPrompt, copyText } from './ui_dialog.js';
import { button, el } from './ui_dom.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const last = new Map(); // pack -> { tab, open } as it was left
const SENTENCE = /^(?!(?:python3?|pip|npm|git) )(?=.{16})[\s\S]*?[A-Za-z',]+ [A-Za-z',]+ [A-Za-z',]+/; // worth trying in a prompt: words, not a name or a command
const NUMBERS = /([A-Z]{1,2}\d{1,3})(?![\dA-Za-z])/;

async function read(pack, signal, chapter) {
    const query = new URLSearchParams(chapter === undefined ? { pack } : { pack, chapter });
    const answer = await fetch('/anomalous/skill_packs/read?' + query, { signal });
    const data = await answer.json().catch(() => ({}));
    if (!answer.ok) throw new Error(data.error === 'gone' ? t('cardsError_gone') : String(data.error || answer.status));
    return data;
}

const pressed = (node, run) => {
    node.tabIndex = 0;
    node.setAttribute('role', 'button');
    node.onclick = run;
    node.onkeydown = (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); run(); } };
    return node;
};

/** `pack`: "pack:<folder>"; `title`: its name; `on`: whether the AI may read it. */
export function openPackReader({ owner, pack, title, on }) {
    const life = new AbortController();
    const kept = last.get(pack) || { tab: '', open: '' };
    last.set(pack, kept);
    let chapters = [], records = [], symptoms = '';
    const texts = new Map(); // chapters read while this window is open

    const root = el('div', 'anomalous-pack');
    const side = el('nav', 'anomalous-pack-side');
    side.setAttribute('aria-label', title);
    const tabs = el('div', 'anomalous-control-tabs');
    tabs.setAttribute('role', 'tablist');
    const search = Object.assign(el('input', 'anomalous-pack-search'), { type: 'search', autocomplete: 'off' });
    const list = el('div', 'anomalous-pack-list');
    side.append(tabs, search, list);
    const page = el('article', 'anomalous-pack-page');
    const main = el('div', 'anomalous-pack-main');
    main.append(page);
    root.append(side, main);
    const close = aiWindow(title, root, () => life.abort());
    root.closest('.anomalous-ai-connect-dialog').classList.add('is-pack-reader');

    const models = name => chapters.find(item => item.name === name)?.models || [];
    /** What a tab lists: {id, number, name, body} each. */
    const rows = () => (kept.tab === 'records'
        ? records.map(item => ({ id: item.id, number: item.number, name: item.name, body: `${item.heading}\n${item.text}` }))
        : chapters.map(item => ({ id: item.name, number: '', name: item.title, body: `${item.title} ${item.name}` })));
    const listed = () => matching(rows(), search.value, item => item.body);

    /** A word of code in a text: a chapter's name leads there, a sentence is copied, anything else stays as it is. */
    function code(text, whole = false) {
        const chapter = text.match(/([\w/-]+)\.md$/)?.[1].replace(/^(?:references|docs)\//, '');
        if (chapter && chapters.some(item => item.name === chapter)) return pressed(el('code', 'anomalous-pack-link', text), () => void open(chapter));
        if (!whole && !SENTENCE.test(text)) return null;
        const node = pressed(el(whole ? 'pre' : 'code', 'anomalous-pack-copy', text), async () => {
            if (!getSelection().isCollapsed) return; // a part of it is being selected
            showWorkbenchToast(await copyText(text) ? t('packCopied') : t('packCopyFailed'));
        });
        node.title = t('packCopy');
        node.append(icon('copy', 12));
        return node;
    }

    /** Plain words with the numbers of records in them leading to those records. */
    function words(text) {
        const parts = text.split(NUMBERS);
        if (parts.length < 2) return null;
        return parts.map((part, at) => {
            const record = at % 2 && records.find(item => item.number === part);
            return record && record.id !== kept.open ? pressed(el('span', 'anomalous-pack-link', part), () => void open(record.id)) : part;
        });
    }

    function drawTabs() {
        const names = records.length ? ['records', 'all'] : [];
        tabs.hidden = !names.length;
        tabs.replaceChildren(...names.map((name) => {
            const tab = button('anomalous-control-tab', t(`packTab_${name}`, { count: name === 'records' ? records.length : chapters.length }), () => {
                kept.tab = name;
                search.value = '';
                drawTabs();
                drawList();
            });
            tab.setAttribute('role', 'tab');
            tab.setAttribute('aria-selected', String(kept.tab === name));
            return tab;
        }));
        search.placeholder = t(kept.tab === 'records' ? 'packSearchRecords' : 'packSearchAll');
        search.setAttribute('aria-label', search.placeholder);
    }

    function drawList() {
        const found = listed();
        const start = kept.tab === 'records' && symptoms && !search.value.trim() ? [{ id: symptoms, icon: 'question', name: t('packSymptoms') }] : [];
        list.replaceChildren(...[...start, ...found].map((item) => {
            const row = button('anomalous-pack-row', undefined, () => void open(item.id));
            row.dataset.id = item.id;
            if (item.icon) row.append(icon(item.icon, 15));
            else if (item.number) row.append(el('small', '', item.number));
            row.append(el('span', '', item.name));
            return row;
        }));
        if (!found.length) list.append(el('p', 'anomalous-pack-none', t('packNone')));
        list.scrollTop = 0;
        mark();
    }

    function mark() {
        for (const row of list.querySelectorAll('.anomalous-pack-row')) {
            const on = row.dataset.id === kept.open;
            row.toggleAttribute('aria-current', on);
            if (on) row.scrollIntoView({ block: 'nearest' });
        }
    }

    /** The page's top: back to the list (narrow), a line over the name. */
    function heading(over, name) {
        const back = button('anomalous-pack-back', t('packBack'), () => { root.classList.remove('is-reading'); });
        const head = el('header', 'anomalous-pack-head');
        head.append(back, el('small', '', over), el('h3', '', name));
        return head;
    }
    const only = name => (models(name).length ? t('packOnly', { models: models(name).join(' / ') }) : '');

    function foot(record) {
        const bar = el('footer', 'anomalous-pack-foot');
        const near = listed(), at = near.findIndex(item => item.id === record.id);
        for (const [step, word] of [[-1, 'packPrev'], [1, 'packNext']]) {
            const turn = button('anomalous-ai-block-use', t(word), () => void open(near[at + step].id));
            turn.disabled = at < 0 || !near[at + step];
            bar.append(turn);
        }
        const ask = button('anomalous-btn anomalous-btn-primary', t('packTry'), () => void tryIt(record));
        ask.disabled = !on;
        ask.title = t(on ? 'packTryHint' : 'packTryOff');
        bar.append(ask);
        return bar;
    }

    async function tryIt(record) {
        const name = [record.number, record.name].filter(Boolean).join(' ');
        const wish = (await anomalousPrompt(t('packTryAsk'), '', t('packTry'), { multiline: true, rows: 3, maxLength: 1000 }))?.trim();
        if (!wish || life.signal.aborted) return;
        const where = t('packTryWhere', { chapter: `${pack}/${record.chapter}`, heading: record.heading });
        await startTask(owner, { title: t('packTryTask', { name }), note: [t('packTryWish', { wish }), where, only(record.chapter)].filter(Boolean).join('\n') }, close);
    }

    /** Opens record or chapter `id`. */
    async function open(id) {
        const record = records.find(item => item.id === id);
        kept.open = id;
        root.classList.add('is-reading');
        mark();
        if (record) {
            const over = [record.number, record.when, only(record.chapter)].filter(Boolean).join(' · ');
            page.replaceChildren(heading(over, record.name), markdownView(record.text, { code, words }));
            main.replaceChildren(page, foot(record));
        } else {
            const { title: name } = chapters.find(item => item.name === id);
            main.replaceChildren(page);
            page.replaceChildren(heading(only(id), name), el('p', 'anomalous-pack-none', t('packLoading')));
            try {
                if (!texts.has(id)) texts.set(id, (await read(pack, life.signal, id)).text);
            } catch (error) {
                if (!life.signal.aborted && kept.open === id) page.lastChild.textContent = t('packFailed', { error: error.message });
                return;
            }
            if (life.signal.aborted || kept.open !== id) return;
            page.lastChild.replaceWith(markdownView(texts.get(id).replace(/^\s*#\s+.*\n/, ''), { code, words })); // its first heading is its name above
        }
        page.scrollTop = 0;
    }

    /** Nothing chosen yet: what is in here and how to go about it. */
    function welcome() {
        const steps = el('ol');
        steps.append(...['packHow1', 'packHow2', 'packHow3'].map(key => el('li', '', t(key))));
        const box = el('div', 'anomalous-pack-welcome');
        box.append(el('h3', '', t('packWelcome', { count: records.length })), el('p', '', t('packWhat')), steps);
        if (symptoms) box.append(button('anomalous-btn anomalous-btn-primary', t('packSymptoms'), () => void open(symptoms)));
        page.replaceChildren(box);
    }

    search.oninput = drawList;
    list.onkeydown = (event) => {
        if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
        event.preventDefault();
        const next = event.target.closest('.anomalous-pack-row')?.[event.key === 'ArrowDown' ? 'nextElementSibling' : 'previousElementSibling'];
        next?.focus();
    };
    page.append(el('p', 'anomalous-pack-none', t('packLoading')));

    void (async () => {
        try {
            const data = await read(pack, life.signal);
            const found = await Promise.all(data.records.map(name => read(pack, life.signal, name)));
            if (life.signal.aborted) return;
            ({ chapters, symptoms } = data);
            for (const { name, text } of found) texts.set(name, text);
            records = byNumber(found.flatMap(({ name, text }) => recordsOf(name, text)));
        } catch (error) {
            if (!life.signal.aborted) page.replaceChildren(el('p', 'anomalous-pack-none', t('packFailed', { error: error.message })));
            return;
        }
        if (!kept.tab || !records.length) kept.tab = records.length ? 'records' : 'all';
        if (![...records.map(item => item.id), ...chapters.map(item => item.name)].includes(kept.open)) kept.open = '';
        drawTabs();
        drawList();
        if (kept.open) void open(kept.open);
        else if (records.length) welcome();
        else if (chapters.length) {
            void open(chapters[0].name);
            root.classList.remove('is-reading'); // narrow: the list first
        } else page.replaceChildren();
    })();
}
