/**
 * The shield's card and the same choice in Settings: five safety levels side by side (off, light,
 * standard, green and custom), one plain line on what the chosen level does, and under 「自定义」
 * a show / blur / hide choice each for sensitive, R18+ and unrated media. The card's head leads to
 * the rating rules. Picking redraws in place, so the line under the levels always matches.
 */
import { translate as t } from './locales_gallery.js';
import { openFloat } from './ui_float_pop.js';
import { customChoices, customRatings, modes } from './media_visibility.js';
import { customChoice, manageRules, setCustomChoice, setVisibility, visibility } from './ui_visibility.js';

function el(tag, className, text = '') {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

function choice(parent, label, key, on, run) {
    const pick = el('button', '', label);
    pick.type = 'button';
    pick.dataset.key = key;
    pick.setAttribute('aria-pressed', String(on));
    pick.onclick = run;
    parent.append(pick);
    return pick;
}

/** Draws the levels into `parent` and keeps them current; `onChange()` hears a pick. */
export function levelChooser(parent, onChange = () => {}) {
    parent.classList.add('amb-shield-chooser');
    function draw() {
        // Redrawing replaces the buttons: keep the keyboard on the one just used.
        const focused = parent.contains(document.activeElement) ? document.activeElement.dataset.key : '';
        const mode = visibility();
        const levels = el('div', 'amb-shield-levels');
        levels.setAttribute('role', 'group');
        levels.setAttribute('aria-label', t('visTitle'));
        for (const value of modes) {
            const pick = choice(levels, t('vis_' + value), 'mode-' + value, value === mode, () => {
                setVisibility(value);
                draw();
                onChange();
            });
            pick.className = 'amb-shield-level';
            pick.dataset.mode = value;
        }
        const below = [];
        if (mode === 'custom') {
            const rows = el('div', 'amb-shield-rows');
            const now = customChoice();
            for (const rating of customRatings) {
                const line = el('div', 'amb-shield-row');
                const name = el('span', 'amb-shield-row-name', t('rate_' + rating));
                const options = el('div', 'amb-shield-seg');
                options.setAttribute('role', 'group');
                options.setAttribute('aria-label', name.textContent);
                for (const value of customChoices) {
                    choice(options, t('visChoice_' + value), rating + '-' + value, now[rating] === value, () => {
                        setCustomChoice(rating, value);
                        draw();
                        onChange();
                    }).dataset.choice = value;
                }
                line.dataset.rating = rating;
                line.append(name, options);
                rows.append(line);
            }
            below.push(rows);
        }
        below.unshift(el('p', 'amb-shield-say', t('visSay_' + mode)));
        parent.replaceChildren(levels, ...below);
        if (focused) parent.querySelector(`[data-key="${focused}"]`)?.focus();
    }
    draw();
    return draw;
}

export function openShieldPanel(shield, owner) {
    openFloat(shield, (pop, close) => {
        const head = el('div', 'amb-shield-head');
        head.append(el('b', '', t('visTitle')));
        const manage = el('button', 'amb-shield-manage', t('visManage'));
        manage.type = 'button';
        manage.onclick = () => {
            close();
            void manageRules(owner.currentShellPage());
        };
        head.append(manage);
        const body = el('div', '');
        pop.append(head, body);
        levelChooser(body);
    }, { className: 'amb-vis-menu amb-shield-panel', label: t('visTitle') });
}
