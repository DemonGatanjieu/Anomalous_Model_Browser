/**
 * What the settings page is built from (ui_settings_page.js and the cards other modules draw on it): a row
 * (name, what it does, its control), the controls, a card of rows, and a card folded to one line that names
 * what is in it (`fold`). A long help text shows its first sentence; the 「?」 by the name opens the rest.
 */

import { translate as t } from './locales.js';
import { button, el } from './ui_dom.js';

const WHOLE = 84; // a help text no wider than this many Latin letters (half as many Chinese ones) stands whole
const width = text => [...text].reduce((sum, char) => sum + (char > '\u2e7f' ? 2 : 1), 0);

/** [first sentence, the rest]; a short text is not cut. */
export function splitHelp(text) {
    const whole = String(text || '').trim();
    const first = width(whole) > WHOLE && whole.match(/^.*?(?:[。！？]|[.!?](?=\s))/s)?.[0];
    return first ? [first, whole.slice(first.length).trim()] : [whole, ''];
}

/** Writes `text` as what `line` (a row) does; what it said before, opened or not, goes. */
export function setHelp(line, text) {
    const [first, rest] = splitHelp(text);
    const help = line.querySelector('.anomalous-scan-setting-help');
    help.textContent = first;
    line.querySelector('.anomalous-settings-ask')?.remove();
    if (!rest) return;
    const tail = el('span', 'anomalous-settings-rest', /[。！？]$/.test(first) ? rest : ` ${rest}`);
    tail.hidden = true;
    help.append(tail);
    const name = line.querySelector('.anomalous-scan-setting-title');
    const ask = button('anomalous-settings-ask', '?', () => {
        tail.hidden = !tail.hidden;
        ask.setAttribute('aria-expanded', String(!tail.hidden));
    }, t('settingsMoreAbout'));
    ask.setAttribute('aria-label', `${t('settingsMoreAbout')}: ${name.firstChild.textContent}`);
    ask.setAttribute('aria-expanded', 'false');
    name.firstChild.after(ask);
}

/** A row: name and what it does on the left, its control on the right. `help`: the words themselves. */
export function row(titleKey, helpKey, control, { help = null } = {}) {
    const line = el('div', 'anomalous-scan-setting');
    line.dataset.setting = titleKey;
    const copy = el('span', 'anomalous-scan-setting-copy');
    const title = el('span', 'anomalous-scan-setting-title');
    title.append(el('span', '', t(titleKey)));
    copy.append(title);
    line.append(copy, control);
    const helpText = help ?? (helpKey ? t(helpKey) : '');
    if (helpText) {
        copy.append(el('small', 'anomalous-scan-setting-help'));
        setHelp(line, helpText);
    }
    if (control.tagName === 'INPUT' && !control.getAttribute('aria-label')) control.setAttribute('aria-label', t(titleKey));
    return line;
}

/** Choices side by side; `onPick(value)` when one is clicked. */
export function segment(choices, current, onPick) {
    const box = el('div', 'anomalous-scan-segment');
    box.setAttribute('role', 'radiogroup');
    for (const [value, labelKey] of choices) {
        const choice = button('anomalous-scan-segment-btn', t(labelKey), () => onPick(value));
        choice.setAttribute('role', 'radio');
        choice.setAttribute('aria-checked', String(value === current));
        box.append(choice);
    }
    return box;
}

export function toggleSwitch(checked, onChange) {
    const input = el('input', 'anomalous-scan-switch');
    input.type = 'checkbox';
    input.checked = checked;
    input.onchange = () => onChange(input.checked);
    return input;
}

/** A slider with its value shown as a percentage. */
export function slider(value, { min, max, step }, onCommit) {
    const box = el('label', 'anomalous-settings-slider');
    const input = el('input');
    input.type = 'range';
    Object.assign(input, { min: String(min), max: String(max), step: String(step), value: String(value) });
    const shown = el('span', 'anomalous-settings-slider-value', `${Math.round(value * 100)}%`);
    input.oninput = () => { shown.textContent = `${Math.round(Number(input.value) * 100)}%`; onCommit(Number(input.value)); };
    box.append(input, shown);
    return box;
}

export const smallButton = (label, onClick) => button('anomalous-scan-secondary anomalous-scan-small-btn', label, onClick);

/** A card: its title, then `rows`. */
export function group(titleKey, ...rows) {
    const box = el('section', 'anomalous-scan-card anomalous-scan-group');
    box.dataset.setting = titleKey;
    box.append(el('h3', 'anomalous-scan-group-title', t(titleKey)), ...rows);
    return box;
}

/** `card` behind one line: its title and what is in it (`hint`, else its rows' names). `opened`, a Set of names, keeps which stand open. */
export function fold(card, name, opened, hint = '') {
    const box = el('details', 'anomalous-settings-fold');
    const rows = [...card.querySelectorAll('.anomalous-scan-setting')].map(line => t(line.dataset.setting));
    const head = el('summary', 'anomalous-settings-fold-head');
    head.append(el('span', 'anomalous-settings-fold-title', card.querySelector('h3').textContent),
        el('span', 'anomalous-settings-fold-hint', hint || rows.join(' · ')));
    box.append(head, card);
    box.open = opened.has(name);
    box.ontoggle = () => { if (box.open) opened.add(name); else opened.delete(name); };
    box.dataset.settingsSection = name;
    return box;
}

/** A line among the folded ones that goes straight to a page of its own. */
export function leap(titleKey, hint, onClick) {
    const line = button('anomalous-settings-fold-head is-leap', undefined, onClick);
    line.append(el('span', 'anomalous-settings-fold-title', t(titleKey)), el('span', 'anomalous-settings-fold-hint', hint));
    return line;
}
