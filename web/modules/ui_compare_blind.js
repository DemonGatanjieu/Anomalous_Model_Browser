/**
 * 两张两张比: the pictures of 比一比 two at a time from the same seed, with no word on which set made which, a side by
 * chance. One presses the better one, or that they are much the same (the arrow keys do too); after the last
 * pair, or whenever one has seen enough, the sets are named, the best first, with what each has unlike the others
 * and the buttons that keep it.
 */

import { translate as t } from './locales.js';
import { hasWinner, pairsOf, standings } from './compare_plan.js';
import { button, el } from './ui_dom.js';

/** Draws the pair to look at, or the outcome, into `panel`. `state.blind`: { pairs, answers, over }, kept while the page is open. */
export function renderBlind(panel, page) {
    const { state, shown, cells, rerender } = page;
    const blind = state.blind;
    blind.pairs ||= pairsOf(shown.length, cells[0].length);
    blind.answers ||= [];
    const leave = button('anomalous-saveback-btn', t('compareBlindLeave'), () => { state.blind = null; rerender(); });
    if (blind.over || blind.answers.length >= blind.pairs.length) return outcome(panel, page, leave);

    const answer = (value) => {
        blind.answers.push(value);
        rerender();
    };
    const { time, sides } = blind.pairs[blind.answers.length];
    const head = el('div', 'anomalous-cmp-head');
    head.append(el('h3', 'anomalous-rv-heading', t('compareBlindAsk')), el('span', 'anomalous-wfd-muted', t('compareBlindAt', { now: blind.answers.length + 1, count: blind.pairs.length })));
    const pair = el('div', 'anomalous-cmp-pair');
    sides.forEach((set, side) => {
        const press = button('anomalous-cmp-picture', null, () => answer(side), t(side ? 'compareRight' : 'compareLeft'));
        const picture = el('img');
        picture.src = page.imageUrl(page.imageOf(cells[set][time]));
        picture.alt = t(side ? 'compareRight' : 'compareLeft');
        press.append(picture);
        pair.append(press);
    });
    const buttons = el('div', 'anomalous-cmp-answers');
    buttons.append(button('anomalous-saveback-btn is-main', `← ${t('compareLeft')}`, () => answer(0)), button('anomalous-saveback-btn', t('compareDraw'), () => answer(null)),
        button('anomalous-saveback-btn is-main', `${t('compareRight')} →`, () => answer(1)));
    const foot = el('div', 'anomalous-cmp-answers');
    if (blind.answers.length) {
        foot.append(button('anomalous-saveback-btn', t('compareBlindBack'), () => { blind.answers.pop(); rerender(); }),
            button('anomalous-saveback-btn', t('compareBlindEnd'), () => { blind.over = true; rerender(); }));
    }
    foot.append(leave);
    const box = el('div', 'anomalous-cmp-blind');
    box.tabIndex = -1;
    box.onkeydown = (event) => {
        const value = { ArrowLeft: 0, ArrowRight: 1, ArrowDown: null }[event.key];
        if (value === undefined || event.repeat) return;
        event.preventDefault();
        event.stopPropagation();
        answer(value);
    };
    box.append(head, pair, buttons, foot);
    panel.append(box);
    box.focus({ preventScroll: true });
    return undefined;
}

function outcome(panel, { state, shown, cells, values, imageOf, imageUrl, actions, setWords, rerender }, leave) {
    const { pairs, answers } = state.blind;
    const rows = standings(shown.length, pairs, answers);
    const won = hasWinner(rows);
    const head = el('div', 'anomalous-cmp-head');
    head.append(el('h3', 'anomalous-rv-heading', t(won ? 'compareWinner' : 'compareNoWinner', { name: shown[rows[0].set].name })));
    const list = el('ol', 'anomalous-cmp-outcome');
    rows.forEach(({ set, wins, met }, place) => {
        const row = el('li', `anomalous-cmp-place${won && !place ? ' is-winner' : ''}`);
        const picture = el('img');
        picture.src = imageUrl(imageOf(cells[set][0]));
        picture.alt = '';
        const words = setWords(shown[set], values[set], set === 0);
        words.append(el('span', 'anomalous-wfd-muted', t(met ? 'compareWon' : 'compareNotMet', { wins, met })));
        const buttons = el('div', 'anomalous-cmp-actions');
        buttons.append(...actions(shown[set]));
        if (won && !place) buttons.firstElementChild.classList.add('is-main');
        row.append(picture, words, buttons);
        list.append(row);
    });
    const foot = el('div', 'anomalous-cmp-answers');
    foot.append(button('anomalous-saveback-btn', t('compareBlindAgain'), () => { state.blind = {}; rerender(); }), leave);
    panel.append(head, list, foot);
}
