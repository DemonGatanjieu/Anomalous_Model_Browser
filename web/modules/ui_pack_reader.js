/**
 * A reference pack opened for a person to look through (from its side on the AI page, ui_ai_cards.js): the same cards the
 * AI finds in it (api/skill_pack_cards.py), by group, each with when it is worth reading; one pressed opens in their
 * place. Searching asks the server, so words find for the user what they find for the AI. In a text an English sentence
 * is copied with one press, to be tried in the user's own prompt, a card's number or a chapter's name leads there, and a
 * card can be handed to the AI to try (a task, ui_ai_handoff.js). Read when the window opens
 * (GET /anomalous/skill_packs/read) and gone with it; only what was open last is remembered, until the page is reloaded.
 */
import { translate as t } from './locales_cards.js';
import { resolveLocale } from './locales.js';
import { markdownView } from './markdown_view.js';
import { aiWindow } from './ui_ai_connect.js';
import { startTask } from './ui_ai_handoff.js';
import { icon } from './ui_ai_icons.js';
import { anomalousPrompt, copyText } from './ui_dialog.js';
import { button, el } from './ui_dom.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const last = new Map(); // pack -> { group, card } as it was left
const SENTENCE = /^(?!(?:python3?|pip|npm|git) )(?=.{16})[\s\S]*?[A-Za-z',]+ [A-Za-z',]+ [A-Za-z',]+/; // worth trying in a prompt: words, not a name or a command
const NUMBERS = /([A-Z]{1,2}\d{1,3})(?![\dA-Za-z])/;
const PAUSE = 250; // ms after the last letter typed before a search is sent

async function read(pack, signal, more = {}) {
    const answer = await fetch('/anomalous/skill_packs/read?' + new URLSearchParams({ pack, ...more }), { signal });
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
const only = card => (card.models.length ? t('packOnly', { models: card.models.join(' / ') }) : '');

/** `pack`: "pack:<folder>"; `title`: its name; `on`: whether the AI may read it. */
export function openPackReader({ owner, pack, title, on }) {
    const life = new AbortController();
    const kept = last.get(pack) || { group: '', card: '' };
    last.set(pack, kept);
    let groups = [], cards = [], chapters = {};
    let shown = { name: '', cards: [], back: '' }; // the cards on the right: a group's, a chapter's, or what a search found
    let asked = 0, wait = 0; // the search under way: its number, and the timer before it is sent
    const texts = new Map(); // read while this window is open

    const root = el('div', 'anomalous-pack');
    const side = el('nav', 'anomalous-pack-side');
    side.setAttribute('aria-label', title);
    const search = Object.assign(el('input', 'anomalous-pack-search'), { type: 'search', autocomplete: 'off', placeholder: t('packSearch'), maxLength: 100 });
    search.setAttribute('aria-label', t('packSearch'));
    const list = el('div', 'anomalous-pack-list');
    side.append(search, list);
    const page = el('div', 'anomalous-pack-page');
    const main = el('div', 'anomalous-pack-main');
    main.append(page);
    root.append(side, main);
    const close = aiWindow(title, root, () => { clearTimeout(wait); life.abort(); });
    root.closest('.anomalous-ai-connect-dialog').classList.add('is-pack-reader');
    const note = words => el('p', 'anomalous-pack-none', words);
    page.append(note(t('packLoading')));

    /** What is on the right: narrow, the groups give way to it. */
    function put(at, ...nodes) {
        root.dataset.at = at;
        main.classList.toggle('is-text', at === 'text');
        main.replaceChildren(page);
        page.replaceChildren(...nodes);
        page.scrollTop = 0;
    }

    function drawGroups() {
        list.replaceChildren(...groups.map((group) => {
            const row = button('anomalous-pack-row', undefined, () => { search.value = ''; openGroup(group.id); });
            row.toggleAttribute('aria-current', !search.value.trim() && group.id === kept.group);
            row.append(el('span', '', group.name), el('small', '', String(group.cards.length)));
            return row;
        }));
    }

    function tile(card) {
        const node = button('anomalous-pack-card', undefined, () => void open(card));
        node.dataset.id = card.id;
        const name = [card.number, card.title].filter(Boolean).join(' ');
        node.append(el('strong', '', card.when || name));
        if (card.when) node.append(el('span', '', name));
        if (card.models.length) node.append(el('small', '', only(card)));
        return node;
    }

    /** `cards` under `name`; `back`: what the way back to them says; `from`: the card just read, back in its place. */
    function showCards({ name, cards, back = name }, from = '') {
        shown = { name, cards, back };
        kept.card = '';
        const head = el('header', 'anomalous-pack-head');
        head.append(button('anomalous-pack-back is-narrow', t('packBackGroups'), () => { search.value = ''; root.dataset.at = 'groups'; drawGroups(); }), el('h3', '', name));
        const grid = el('div', 'anomalous-pack-cards');
        grid.append(...cards.map(tile));
        put('cards', head, cards.length ? grid : note(t('packNone')));
        const read = from && [...grid.children].find(node => node.dataset.id === from);
        if (!read) return;
        read.scrollIntoView({ block: 'center' });
        read.focus({ preventScroll: true });
    }

    function openGroup(id, from) {
        asked++;
        clearTimeout(wait);
        const group = groups.find(item => item.id === id) || groups[0];
        kept.group = group.id;
        drawGroups();
        showCards(group, from);
    }

    function find() {
        clearTimeout(wait);
        const words = search.value.trim(), number = ++asked;
        if (!words) { openGroup(kept.group); return; }
        wait = setTimeout(async () => {
            try {
                const { found } = await read(pack, life.signal, { find: words });
                if (number !== asked) return;
                drawGroups();
                showCards({ name: t('packFound', { count: found.length }), cards: found.map(id => cards.find(card => card.id === id)).filter(Boolean), back: t('packResults') });
            } catch (error) {
                if (!life.signal.aborted && number === asked) put('cards', note(t('packFailed', { error: error.message })));
            }
        }, PAUSE);
    }

    /** A word of code in a text: a chapter's name leads to its cards, a sentence is copied, anything else stays as it is. */
    function code(text, whole = false) {
        const chapter = text.match(/([\w/-]+)\.md$/)?.[1].replace(/^(?:references|docs)\//, '');
        if (chapter && Object.hasOwn(chapters, chapter)) {
            return pressed(el('code', 'anomalous-pack-link', text), () => showCards({ name: chapters[chapter], cards: cards.filter(card => card.chapter === chapter) }));
        }
        if (!whole && !SENTENCE.test(text)) return null;
        const node = pressed(el(whole ? 'pre' : 'code', 'anomalous-pack-copy', text), async () => {
            if (!getSelection().isCollapsed) return; // a part of it is being selected
            showWorkbenchToast(await copyText(text) ? t('packCopied') : t('packCopyFailed'));
        });
        node.title = t('packCopy');
        node.append(icon('copy', 12));
        return node;
    }

    /** Plain words with the numbers of cards in them leading to those cards. */
    function words(text) {
        const parts = text.split(NUMBERS);
        if (parts.length < 2) return null;
        return parts.map((part, at) => {
            const card = at % 2 && cards.find(item => item.number === part);
            return card && card.id !== kept.card ? pressed(el('span', 'anomalous-pack-link', part), () => void open(card)) : part;
        });
    }

    function foot(card) {
        const bar = el('footer', 'anomalous-pack-foot');
        const at = shown.cards.indexOf(card);
        for (const [step, word] of [[-1, 'packPrev'], [1, 'packNext']]) {
            const turn = button('anomalous-ai-block-use', t(word), () => void open(shown.cards[at + step]));
            turn.disabled = at < 0 || !shown.cards[at + step];
            bar.append(turn);
        }
        const ask = button('anomalous-btn anomalous-btn-primary', t('packTry'), () => void tryIt(card));
        ask.disabled = !on;
        ask.title = t(on ? 'packTryHint' : 'packTryOff');
        bar.append(ask);
        return bar;
    }

    async function tryIt(card) {
        const wish = (await anomalousPrompt(t('packTryAsk'), '', t('packTry'), { multiline: true, rows: 3, maxLength: 1000 }))?.trim();
        if (!wish || life.signal.aborted) return;
        const name = [card.number, card.title].filter(Boolean).join(' ');
        const lines = [t('packTryWish', { wish }), t('packTryWhere', { name, card: `${pack}/${card.id}` }), only(card)];
        await startTask(owner, { title: t('packTryTask', { name }), note: lines.filter(Boolean).join('\n') }, close);
    }

    async function open(card) {
        kept.card = card.id;
        const head = el('header', 'anomalous-pack-head');
        head.append(button('anomalous-pack-back', t('packBack', { name: shown.back }), () => showCards(shown, card.id)),
            el('small', '', [card.number, card.over, card.tried, only(card)].filter(Boolean).join(' · ')), el('h3', '', card.title));
        if (card.when) head.append(el('p', '', t('packWhen', { when: card.when })));
        const body = note(t('packLoading'));
        put('text', head, body);
        main.append(foot(card));
        try {
            if (!texts.has(card.id)) texts.set(card.id, await read(pack, life.signal, { card: card.id }));
        } catch (error) {
            if (!life.signal.aborted) body.textContent = t('packFailed', { error: error.message });
            return;
        }
        if (!body.isConnected) return;
        const { text, note: own } = texts.get(card.id);
        body.replaceWith(...(own ? [el('p', 'anomalous-pack-note', t('packNote', { note: own }))] : []), markdownView(text, { code, words }));
    }

    search.oninput = find;
    list.onkeydown = (event) => {
        if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
        event.preventDefault();
        event.target.closest('.anomalous-pack-row')?.[event.key === 'ArrowDown' ? 'nextElementSibling' : 'previousElementSibling']?.focus();
    };

    void (async () => {
        try {
            const data = await read(pack, life.signal);
            if (life.signal.aborted) return;
            ({ cards, chapters } = data);
            groups = data.groups.map(({ id, title: name }) => ({ id, name: (resolveLocale() === 'zh' ? name.zh : name.en) || name.zh || name.en, cards: cards.filter(card => card.group === id) }));
        } catch (error) {
            if (!life.signal.aborted) page.replaceChildren(note(t('packFailed', { error: error.message })));
            return;
        }
        if (!groups.length) { page.replaceChildren(note(t('packNone'))); return; }
        const card = cards.find(item => item.id === kept.card), fresh = !kept.group;
        openGroup(kept.group);
        if (card) void open(card);
        else if (fresh) root.dataset.at = 'groups'; // narrow: what there is, first
    })();
}
