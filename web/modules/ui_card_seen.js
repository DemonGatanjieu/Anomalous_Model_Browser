/**
 * The cards an AI read, named where it read them and beside what it drew after (ui_copilot_stream.js), so a wrong one can
 * be found. Resting on a name shows what the card is about and how it begins (ui_hover_preview.js); pressing it opens the
 * whole text with the switch that keeps it from the AI, and one of the user's own can be written again there
 * (ui_card_edit.js); a pack looked through opens as a pack (ui_pack_reader.js). AMB knows
 * that a card was read, not that it was followed, and says no more than that. The text is the card's as it stands now
 * (GET /anomalous/skill_packs/seen), asked for when a name is rested on or pressed and kept a short while.
 */
import { changeCards, outcomeWords } from './card_change.js';
import { resolveLocale } from './locales.js';
import { translate as t } from './locales_cards.js';
import { markdownView } from './markdown_view.js';
import { aiWindow } from './ui_ai_connect.js';
import { facts, namedSwitch } from './ui_ai_split.js';
import { openCardEditor, standing } from './ui_card_edit.js';
import { button, el } from './ui_dom.js';
import { hoverPreview } from './ui_hover_preview.js';
import { openPackReader } from './ui_pack_reader.js';

const KEPT_MS = 20000; // a card written anew is seen anew
const preview = hoverPreview({ id: 'anomalous-card-seen', className: 'anomalous-card-seen', showDelay: 260, hideDelay: 160 });
const kept = new Map(); // where it was asked -> { at, card: a promise }

const words = value => (resolveLocale() === 'zh' ? value?.zh : value?.en) || value?.en || value?.zh || '';
const nameOf = step => words(step.title) || step.skill;

/** The card of `step` as it stands now; null when it is gone. */
function look(step) {
    const told = step.for_model;
    const query = new URLSearchParams({ name: step.skill, ...(told ? { form: told.form, model: told.model || '', billions: told.billions || 0 } : {}) });
    const old = kept.get(String(query));
    if (old && Date.now() - old.at < KEPT_MS) return old.card;
    const card = fetch(`/anomalous/skill_packs/seen?${query}`).then(async (answer) => {
        if (answer.status === 404) return null;
        if (!answer.ok) throw new Error(answer.statusText || String(answer.status));
        return answer.json();
    });
    kept.clear(); // one at a time is looked at
    kept.set(String(query), { at: Date.now(), card });
    card.catch(() => kept.delete(String(query)));
    return card;
}

/** What `card` is: whose it is, and the models it is for. */
const kindOf = card => [card.kind === 'part' ? t('seenKind_part', { pack: words(card.of) }) : t(`seenKind_${card.kind}`),
    card.models.length && t('packOnly', { models: card.models.join(' / ') })].filter(Boolean).join(' · ');

/** The text without the heading that says its name again. */
const body = card => markdownView(card.text.replace(/^\s*#\s[^\n]*\n+/, ''));

/** Written again after the AI read it: what stands here is not what it read. */
const changed = (card, step) => (card.changed && card.changed > step.at + 1 ? el('p', 'anomalous-card-seen-changed', t('seenChanged')) : null);

/** `trigger`: the name the preview `box` floats by. */
function fill(box, step, trigger) {
    const inside = el('div', 'anomalous-card-seen-inside', t('packLoading'));
    box.append(el('strong', 'anomalous-card-seen-name', nameOf(step)), inside);
    look(step).then((card) => {
        if (!card) return inside.replaceChildren(t('seenGone'));
        const about = words(card.about);
        const begin = card.text && card.kind !== 'advice' && el('div', 'anomalous-card-seen-begin'); // AMB's own is in English, for the AI: what it is about says enough
        if (begin) begin.append(body(card));
        return inside.replaceChildren(...[el('span', 'anomalous-card-seen-kind', kindOf(card)), about && el('p', 'anomalous-card-seen-about', about),
            changed(card, step), begin, el('span', 'anomalous-card-seen-more', t(card.on ? 'seenMore' : 'seenOff'))].filter(Boolean));
    }, error => inside.replaceChildren(t('seenFailed', { detail: error.message }))).then(() => preview.settle(trigger));
}

/** The switch of `card`: off, the AI does not read it again. */
function switchOf(card, said) {
    const toggle = Object.assign(el('input', 'anomalous-scan-switch anomalous-ai-block-switch'), { type: 'checkbox', checked: card.on });
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-label', t('aiBlocksSwitch', { name: words(card.of || card.title) }));
    toggle.onchange = async () => {
        toggle.disabled = true;
        try {
            const answer = await fetch('/anomalous/ai_blocks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ skill: card.switch, on: toggle.checked }) });
            if (!answer.ok) throw new Error((await answer.json().catch(() => ({}))).error || answer.statusText);
            card.on = toggle.checked;
            kept.clear();
            said.textContent = t(card.on ? 'seenOnNow' : 'seenOffNow');
        } catch (error) {
            toggle.checked = card.on;
            said.textContent = t('seenFailed', { detail: error.message });
        }
        toggle.disabled = false;
    };
    return namedSwitch(toggle);
}

/** What can be done with a card of the user's own: write it again, or take AMB's text back; null for the others. */
function actions(card, step, said, redraw) {
    if (card.kind !== 'card' || card.problem) return null;
    const name = nameOf(step), stands = standing(card, name);
    const box = el('div', 'anomalous-ai-card-actions');
    const done = data => redraw(outcomeWords(data, name, step.skill).text);
    box.append(button('anomalous-ai-block-use', t('cardsEdit'), () => openCardEditor(step.skill, name, done)));
    if (stands) box.append(button('anomalous-ai-block-use', stands.label, async (event) => {
        const pressed = event.currentTarget;
        if (!await stands.sure()) return;
        pressed.disabled = true;
        const data = await changeCards('restore', step.skill);
        if (!data.error) return done(data);
        pressed.disabled = false;
        said.textContent = outcomeWords(data, name, step.skill).text;
    }));
    return box;
}

/** Fills `root` with the card of `step` as it stands now, `news` in place of the usual note. A pack has a window of its own: it is answered, and nothing drawn. */
async function draw(root, step, news = '') {
    let card = null, failed = '';
    try {
        card = await look(step);
    } catch (error) {
        failed = t('seenFailed', { detail: error.message });
    }
    if (card?.kind === 'pack') return card;
    if (!card) root.replaceChildren(el('p', '', failed || t('seenGone')));
    else {
        const said = el('p', 'anomalous-card-seen-note', news || t(card.kind === 'part' ? 'seenNotePack' : 'seenNote'));
        said.setAttribute('role', 'status');
        const text = el('div', 'anomalous-card-seen-text');
        text.append(body(card));
        const redraw = (words_) => { kept.clear(); return draw(root, step, words_); };
        root.replaceChildren(...[facts([[t('cardsFrom'), kindOf(card)]]), switchOf(card, said), said, changed(card, step),
            card.state && el('p', '', standing(card, nameOf(step)).said), actions(card, step, said, redraw), text].filter(Boolean));
    }
    return null;
}

async function open(step, owner) {
    const root = el('div', 'anomalous-ai-connect anomalous-card-seen-page');
    const pack = await draw(root, step);
    if (pack) return openPackReader({ owner, pack: pack.switch, title: words(pack.title), on: pack.on });
    return aiWindow(nameOf(step), root);
}

/** A line "`lead` card, card": `steps`, one for each card read (copilot_events.js); null for none. */
export function cardsSeen(steps, lead, owner) {
    if (!steps?.length) return null;
    const line = el('div', 'anomalous-card-seen-line', lead);
    line.append(...steps.map((step) => {
        const node = button('anomalous-card-seen-link', nameOf(step), () => { preview.hide(); open(step, owner); });
        preview.bind(node, box => fill(box, step, node));
        return node;
    }));
    return line;
}
