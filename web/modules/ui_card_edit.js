/**
 * Writing one of the user's cards again, and taking AMB's own text back (api/skill_card_edit.py), the same from the list
 * on the AI page (ui_ai_cards.js) and from a card an AI read (ui_card_seen.js). The window holds the text the AI gets, as
 * it stands in the file at that moment; closing it with words not saved asks first, and a save that failed keeps them.
 */
import { changeCards, outcomeWords } from './card_change.js';
import { translate as t } from './locales_cards.js';
import { aiWindow } from './ui_ai_connect.js';
import { anomalousConfirm } from './ui_dialog.js';
import { button, el } from './ui_dom.js';

/** How `card` (its `state` and `news`) stands to AMB's own: what to say, and AMB's text for the taking; null when it is AMB's, or none of AMB's. */
export function standing(card, name) {
    if (!card.state) return null;
    const untouched = card.state === 'newer';
    return {
        said: t(`cardsSaid_${card.state}${card.news ? 'News' : ''}`),
        label: t(untouched ? 'cardsTakeNew' : 'cardsRestore'),
        sure: () => untouched || anomalousConfirm(t('cardsAskRestore', { name }), undefined, { okLabel: t('cardsRestore'), okClass: 'anomalous-btn-primary' }),
    };
}

/** Opens card `id`, called `name`, for writing; `saved(answer)` gets the server's lists after a save. */
export async function openCardEditor(id, name, saved) {
    const root = el('div', 'anomalous-ai-connect anomalous-card-edit');
    const said = el('p', 'anomalous-ai-card-said');
    said.setAttribute('role', 'status');
    const say = (text, bad = false) => { said.textContent = text; said.classList.toggle('is-error', bad); };
    const box = el('textarea', 'anomalous-card-edit-text');
    box.setAttribute('aria-label', t('cardsEditTitle', { name }));
    Object.assign(box, { spellcheck: false, disabled: true });
    let card = null;
    const mayClose = () => !card || box.value === card.text
        || anomalousConfirm(t('cardsAskLeave'), undefined, { okLabel: t('cardsLeave'), cancelLabel: t('cardsStay') });
    const save = button('anomalous-btn anomalous-btn-primary', t('cardsSave'), async () => {
        if (save.disabled) return;
        save.disabled = box.disabled = true;
        say(t('cardsWorking'));
        const data = await changeCards('save', id, { text: box.value, was: card.stamp });
        if (!data.error) {
            close();
            saved(data);
            return;
        }
        save.disabled = box.disabled = false;
        say(outcomeWords(data, name, id).text, true);
        box.focus();
    });
    save.disabled = true;
    const foot = el('div', 'anomalous-card-edit-foot');
    foot.append(save, button('anomalous-ai-block-use', t('dialogCancel'), async () => { if (await mayClose()) close(); }), said);
    root.append(el('p', 'anomalous-ai-card-said', t('cardsEditNote')), box, foot);
    root.addEventListener('keydown', (event) => {
        if (event.key.toLowerCase() !== 's' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
        event.preventDefault();
        event.stopPropagation(); // ComfyUI would save the workflow
        save.click();
    });
    const close = aiWindow(t('cardsEditTitle', { name }), root, null, mayClose);
    try {
        const answer = await fetch(`/anomalous/skill_packs/seen?${new URLSearchParams({ name: id })}`);
        const found = await answer.json();
        if (!answer.ok || found.problem) throw new Error(t('cardsError_gone'));
        box.value = found.text;
        card = { ...found, text: box.value }; // as the box gives it back
        save.disabled = box.disabled = false;
        box.focus({ preventScroll: true });
        box.setSelectionRange(0, 0);
    } catch (error) {
        say(t('seenFailed', { detail: error.message }), true);
    }
}
