/**
 * The user's own cards and reference packs beside AMB's advice, as the groups of a list (ui_ai_split.js, shown by
 * ui_ai_blocks.js): those in the user's folder (api/skill_packs.py; no group while there are none), those that can be
 * added (api/skill_pack_install.py offers: AMB's tried cards, and packs by others, downloaded only after the user
 * confirms), AMB's own, and last how to write one, so a newcomer meets a card to add first and not a file to write.
 * A card's own words can be unfolded, as the AI gets them; a pack opens in a window to read (ui_pack_reader.js). One added keeps its place on the right side, now with its switch. POST /anomalous/skill_packs {do, name} answers
 * with both lists, handed to `apply`. What is under way and the last outcome outlive a redraw.
 */

import { translate as t } from './locales_cards.js';
import { resolveLocale } from './locales.js';
import { anomalousConfirm } from './ui_dialog.js';
import { formatSize } from './file_size.js';
import { button, el } from './ui_dom.js';
import { failureWords } from './net_failure.js';
import { detailHead, facts, namedSwitch } from './ui_ai_split.js';
import { art } from './ui_ai_art.js';
import { icon } from './ui_ai_icons.js';
import { openPackReader } from './ui_pack_reader.js';

let working = null; // { name, words } while a change is under way
let outcome = null; // { name, text, bad } of the last change; `name`: the card it was about

const words = value => (resolveLocale() === 'zh' ? value?.zh : value?.en) || value?.en || value?.zh || '';

/** The outcome of a change in words: the server's result, or why it failed. */
export function outcomeWords(data, name, id) {
    const count = data.result === 'installed' && data.skills?.find(item => item.name === id)?.cards; // a pack's
    if (count) return { text: t('cardsDone_split', { name, count }), bad: false };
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
        outcome = what === 'open' && !data.error ? null : { ...outcomeWords(data, name, item.name), name: item.name };
        if (data.skills) tools.apply({ skills: data.skills, offers: data.offers });
    } catch (error) {
        outcome = { ...outcomeWords({ error: 'other', detail: error.message }, name), name: item.name };
    }
    working = null;
    tools.redraw();
}

/** A button for `item`: what is under way in its place, still while anything is. */
function act(label, item, run, main = false) {
    const node = button(main ? 'anomalous-btn anomalous-btn-primary' : 'anomalous-ai-block-use', working?.name === item.name ? working.words : label, run);
    node.disabled = Boolean(working);
    return node;
}

const primary = label => ({ okLabel: label, okClass: 'anomalous-btn-primary' });

/** What can be done with `item`: put in one that is offered, or update and remove one that is there. */
function actions(item, tools) {
    const pack = item.kind === 'pack';
    const name = words(item.title);
    const box = el('div', 'anomalous-ai-card-actions');
    if (item.offered) {
        const size = pack ? formatSize(item.size) : '';
        box.append(act(pack ? t('cardsGet', { size }) : t('cardsAdd'), item, async () => {
            const ask = pack && t('cardsAskGet', { name, author: item.author, license: item.license, size });
            if (!pack || await anomalousConfirm(ask, undefined, primary(t('cardsYesGet')))) await change('add', item, t(pack ? 'cardsDownloading' : 'cardsWorking'), tools);
        }, true));
    } else {
        if (pack) {
            const open = button('anomalous-btn anomalous-btn-primary', t('packOpen'), () => openPackReader({ owner: tools.owner, pack: item.name, title: name, on: item.on }));
            open.disabled = Boolean(working);
            box.append(open);
        }
        if (item.can_update) box.append(act(t('cardsUpdate'), item, async () => {
            if (await anomalousConfirm(t('cardsAskUpdate', { name }), undefined, primary(t('cardsUpdate')))) await change('update', item, t('cardsDownloading'), tools);
        }));
        box.append(act(t(pack ? 'cardsRemovePack' : 'cardsRemove'), item, async () => {
            if (await anomalousConfirm(t(pack ? 'cardsAskRemovePack' : 'cardsAskRemove', { name }), undefined, { okLabel: t('cardsRemove') })) await change('remove', item, t('cardsWorking'), tools);
        }));
    }
    return box;
}

/** A card's switch; the words of the last change go with the next one. */
function switchOf(item, tools) {
    const toggle = tools.toggle(item);
    toggle.addEventListener('change', () => { outcome = null; });
    return toggle;
}

/** The last outcome, on its own card's side; on any when that card is gone. */
function said(name, tools) {
    if (!outcome || outcome.name !== name && tools.names.has(outcome.name)) return null;
    const line = el('p', `anomalous-ai-card-said${outcome.bad ? ' is-error' : ''}`, outcome.text);
    line.setAttribute('role', 'status');
    return line;
}

const cardArt = item => (item.kind === 'pack' ? 'card_pack' : item.kind ? 'card_note' : 'card_advice');
const cardIcon = item => (item.kind === 'pack' ? 'box' : item.kind ? 'page' : 'sparkle');

function detail(item, tools) {
    const own = item.kind && !item.offered;
    const by = item.author ? t('cardsBy', { author: item.author, license: item.license }) : '';
    const from = item.kind === 'pack' ? by || t('cardsOwnPack') : item.offered ? t('cardsOwnTest') : item.file || '';
    const source = el('span', '', from);
    if (item.page) {
        const page = el('a', 'anomalous-ai-card-page', t('cardsPage'));
        Object.assign(page, { href: item.page, target: '_blank', rel: 'noopener noreferrer' });
        source.append(' ', page);
    }
    return [
        detailHead({ artNode: art(cardArt(item), 'anomalous-ai-split-art-img', 46), name: words(item.title),
            over: item.offered ? t('cardsOffers') : !own ? t('cardsBuiltin') : item.on && !item.problem ? t('cardsMine') : '',
            actions: item.offered || item.problem ? [] : [namedSwitch(switchOf(item, tools))] }),
        el('p', 'anomalous-ai-split-lead', item.problem ? t(`cardsUnread_${item.problem}`) : words(item.about)),
        facts([[t('cardsModels'), (item.models || []).join(' / ')], [t('cardsInside'), item.cards && t('cardsPack', { count: item.cards })],
            [t('cardsFrom'), from && source], [t('cardsVersion'), item.version]]),
        !item.kind && item.on && el('p', 'anomalous-ai-card-said', t('cardsBuiltinNote')),
        item.kind && actions(item, tools), said(item.name, tools), wording(item),
    ].filter(Boolean);
}

/** A card's whole text, folded: plain text, as it stands in the file. */
function wording(item) {
    if (!item.text) return null;
    const more = el('details', 'anomalous-ai-split-more');
    more.append(el('summary', '', t('cardsText')), el('div', 'anomalous-ai-card-text', item.text));
    return more;
}

/** How to write one, and the way to the folder. */
function newCard(tools) {
    const steps = el('ol', 'anomalous-ai-card-steps');
    steps.append(...['cardsStep1', 'cardsStep2', 'cardsStep3'].map(key => el('li', '', t(key))));
    const box = el('div', 'anomalous-ai-card-actions');
    box.append(act(t('cardsOpen'), { name: '' }, () => change('open', { name: '', title: {} }, t('cardsWorking'), tools), true));
    return [detailHead({ artNode: art('card_new', 'anomalous-ai-split-art-img', 46), name: t('cardsNew') }), steps, box, said('', tools)].filter(Boolean);
}

/** The models a card is for, unless its name says so already. */
const otherModels = item => (item.models || []).filter(model => !words(item.title).toLowerCase().includes(model.split(/[-\s]/)[0].toLowerCase())).join(' / ');

/** What an offered one is: a card of one page (with the models it is for) or a whole pack. */
const kindNote = item => (item.kind === 'card' && item.models?.length ? t('cardsKindFor', { models: item.models.join(' / ') }) : t(`cardsKind_${item.kind}`));

/** The list's groups. `tools`: {owner, managing, redraw, toggle(item), apply({skills, offers})} of ui_ai_blocks.js. */
export function cardGroups(skills, offers, given) {
    const tools = { ...given, names: new Set([...skills, ...offers].map(item => item.name)) };
    const row = item => ({
        key: item.name, name: words(item.title), off: !item.offered && !item.on, faint: Boolean(item.problem),
        icon: icon(cardIcon(item), 15, 'anomalous-ai-split-row-icon'),
        note: item.offered ? kindNote(item) : !item.on && !tools.managing ? t('cardsOff') : otherModels(item),
        toggle: tools.managing && !item.offered && !item.problem && switchOf(item, tools), detail: () => detail(item, tools),
    });
    return [
        { title: t('cardsMine'), rows: skills.filter(item => item.kind).map(row) },
        { title: t('cardsOffers'), rows: offers.map(item => row({ ...item, offered: true })) },
        { title: t('cardsBuiltin'), rows: skills.filter(item => !item.kind).map(row) },
        { title: t('cardsAdvanced'), rows: [{ key: 'new', name: t('cardsNew'), icon: icon('plus', 15, 'anomalous-ai-split-row-icon'), detail: () => newCard(tools) }] },
    ].filter(group => group.rows.length);
}
