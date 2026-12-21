/**
 * The user's own cards and reference packs in the AI's advice (ui_ai_blocks.js, the fold "Advice for the AI"):
 * those in the user's folder (api/skill_packs.py), each with its switch and, opened, what removes or updates it;
 * then those that can be added (api/skill_pack_install.py offers): AMB's tried cards, and packs by others, which
 * are downloaded only after the user confirms. A button opens the folder. POST /anomalous/skill_packs {do, name}
 * answers with both lists, handed to `apply`. What is under way and the last outcome outlive a redraw.
 */

import { translate as t } from './locales_cards.js';
import { resolveLocale } from './locales.js';
import { anomalousConfirm } from './ui_dialog.js';
import { formatSize } from './file_size.js';
import { button, el } from './ui_dom.js';
import { failureWords } from './net_failure.js';

let working = null; // { name, words } while a change is under way
let outcome = null; // { text, bad } of the last change

const words = value => (resolveLocale() === 'zh' ? value?.zh : value?.en) || value?.en || value?.zh || '';

/** The outcome of a change in words: the server's result, or why it failed. */
export function outcomeWords(data, name) {
    if (!data.error) return { text: t(`cardsDone_${data.result}`, { name }), bad: false };
    const key = `cardsError_${data.error}`;
    const detail = data.error === 'network' ? networkWords(data.detail) : String(data.detail || data.message || data.error);
    const text = t(key, { detail });
    return { text: text === key ? data.message || t('cardsError_other', { detail }) : text, bad: true };
}

// net_failure.js names Civitai where a server is meant: here the server is GitHub, so its code is enough.
const networkWords = code => (/^(http:|dns)/.test(String(code)) ? String(code).toUpperCase() : failureWords(code));

async function change(what, item, busy, tools) {
    if (working) return;
    working = { name: item.name, words: busy };
    outcome = null;
    tools.redraw();
    const name = words(item.title);
    try {
        const answer = await fetch('/anomalous/skill_packs', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ do: what, name: item.name }),
        });
        const data = await answer.json().catch(() => ({ error: answer.statusText || String(answer.status) }));
        outcome = what === 'open' && !data.error ? null : outcomeWords(data, name);
        if (data.skills) tools.apply({ skills: data.skills, offers: data.offers });
    } catch (error) {
        outcome = outcomeWords({ error: 'other', detail: error.message }, name);
    }
    working = null;
    tools.redraw();
}

function act(label, item, run) {
    const busy = working?.name === item.name;
    const node = button('anomalous-ai-block-use', busy ? working.words : label, run);
    node.disabled = Boolean(working);
    return node;
}

/** Who a pack is by and how much is in it, a line. */
function source(item) {
    const parts = [
        item.chapters && t('cardsPack', { count: item.chapters }),
        item.author ? t('cardsBy', { author: item.author, license: item.license }) : item.kind === 'pack' && t('cardsOwnPack'),
        item.version && t('cardsVersion', { version: item.version }),
    ].filter(Boolean);
    return parts.length ? el('div', 'anomalous-ai-block-source', parts.join(' · ')) : null;
}

const tags = item => (item.models?.length ? [el('span', 'anomalous-ai-block-offtag is-model', t('cardsOnlyFor', { models: item.models.join(' / ') }))] : []);

/** A card's switch; the words of the last change go with the next one. */
function switchOf(item, tools) {
    const wrap = tools.toggle(item);
    wrap.addEventListener('change', () => { outcome = null; });
    return wrap;
}

function mineRow(item, tools) {
    const pack = item.kind === 'pack';
    const name = words(item.title);
    const remove = act(t(pack ? 'cardsRemovePack' : 'cardsRemove'), item, async () => {
        if (await anomalousConfirm(t(pack ? 'cardsAskRemovePack' : 'cardsAskRemove', { name }), undefined, { okLabel: t('cardsRemove') })) await change('remove', item, t('cardsWorking'), tools);
    });
    const update = pack && item.can_update && act(t('cardsUpdate'), item, async () => {
        if (await anomalousConfirm(t('cardsAskUpdate', { name }), undefined, { okLabel: t('cardsUpdate'), okClass: 'anomalous-btn-primary' })) await change('update', item, t('cardsDownloading'), tools);
    });
    const actions = el('div', 'anomalous-ai-card-actions');
    actions.append(...[update, remove].filter(Boolean));
    return tools.row(item, `skill:${item.name}`, {
        classes: ' is-card', headExtra: tags(item),
        rest: [source(item), item.file && el('div', 'anomalous-ai-block-source', item.file), actions].filter(Boolean),
        toggle: item.problem ? '' : switchOf(item, tools),
        lead: item.problem ? t(`cardsUnread_${item.problem}`) : '',
    });
}

function offerRow(item, tools) {
    const pack = item.kind === 'pack';
    const name = words(item.title);
    const size = pack ? formatSize(item.size) : '';
    const add = act(pack ? t('cardsGet', { size }) : t('cardsAdd'), item, async () => {
        const ask = pack && t('cardsAskGet', { name, author: item.author, license: item.license, size });
        if (!pack || await anomalousConfirm(ask, undefined, { okLabel: t('cardsYesGet'), okClass: 'anomalous-btn-primary' })) await change('add', item, t(pack ? 'cardsDownloading' : 'cardsWorking'), tools);
    });
    const page = pack && el('a', 'anomalous-ai-block-source', t('cardsPage'));
    if (page) Object.assign(page, { href: item.page, target: '_blank', rel: 'noopener noreferrer' });
    return tools.row({ ...item, on: true }, `offer:${item.name}`, {
        classes: ' is-card', headExtra: [...tags(item), add], rest: page ? [page] : [], toggle: '',
        always: [pack ? source(item) : el('div', 'anomalous-ai-block-source', t('cardsOwnTest'))],
    });
}

/**
 * The advice's rows in their parts: AMB's own (`builtin`, rows drawn by the caller), the user's cards and packs of
 * `skills`, and `offers`. `tools`: {row, toggle(item), redraw, apply({skills, offers})} of ui_ai_blocks.js.
 */
export function cardParts(builtin, skills, offers, tools) {
    const open = button('anomalous-ai-blocks-manage', t('cardsOpen'), () => change('open', { name: '', title: {} }, t('cardsWorking'), tools));
    const head = el('div', 'anomalous-ai-cards-head');
    head.append(el('div', 'anomalous-ai-blocks-job', t('cardsMine')), open);
    const parts = [el('div', 'anomalous-ai-blocks-job', t('cardsBuiltin')), ...builtin, head,
        el('div', 'anomalous-ai-blocks-note', t('cardsMineHint')), ...skills.map(item => mineRow(item, tools))];
    if (outcome) {
        const line = el('div', `anomalous-ai-blocks-note${outcome.bad ? ' is-error' : ''}`, outcome.text);
        line.setAttribute('role', 'status');
        parts.push(line);
    }
    if (offers.length) parts.push(el('div', 'anomalous-ai-blocks-job is-offers', t('cardsOffers')), ...offers.map(item => offerRow(item, tools)));
    return parts;
}
