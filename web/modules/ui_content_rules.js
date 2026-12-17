/**
 * 「内容分级」: one window from the shield, Settings and the Gallery filters. How pictures show is this
 * browser's choice; the word lists live on the server and save the moment they change (ui_rule_state.js).
 */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { button, sheet } from './ui_filter_sheet.js';
import { anomalousConfirm } from './ui_dialog.js';
import { visibilityChoice } from './ui_visibility.js';
import { assignTerm, levels, openRuleMenu, ruleSession } from './ui_rule_state.js';
import { tagBrowser } from './ui_tag_browser.js';

export function galleryTags(view, picks, values) {
    for (const key of ['promptTags', 'tags']) picks[key] = new Set(values[key] || []);
    tagBrowser(view, picks, { manage: openRules });
}

const clean = word => word.normalize('NFKC').toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim();

function card(parent, title, className) {
    const box = text(parent, 'section', '', 'amb-rule-card ' + className);
    const head = text(box, 'div', '', 'amb-rule-card-head');
    text(head, 'h3', title);
    return { box, head };
}

function switchBox(parent, name, label) {
    const input = text(parent, 'input', '', 'anomalous-scan-switch amb-rule-switch');
    input.type = 'checkbox';
    input.name = name;
    input.setAttribute('role', 'switch');
    input.setAttribute('aria-label', label);
    input.disabled = true;
    return input;
}

/** One word of a list: the word opens the rating menu; your own words also get a ×. */
function term(parent, word, { own, off, state, save }) {
    const chip = text(parent, 'span', '', 'amb-rule-term');
    chip.classList.toggle('is-builtin', !own);
    chip.classList.toggle('is-off', off);
    const open = button(chip, word, () => openRuleMenu(open, word, state, save), 'amb-rule-word');
    open.setAttribute('aria-haspopup', 'menu');
    open.title = own ? word : t(off ? 'termBuiltinOff' : 'termBuiltin', { word });
    if (!own) return;
    const drop = button(chip, '×', () => save((config, base) => assignTerm(config, base, word, '')), 'amb-rule-x');
    drop.setAttribute('aria-label', t('deleteTerm', { word }));
    drop.title = drop.getAttribute('aria-label');
}

export function openRules() {
    const view = sheet(t('rulesTitle'));
    const { dialog, body, foot } = view;
    dialog.classList.add('amb-rules');

    card(body, t('visTitle'), 'amb-rule-show').box.append(visibilityChoice());

    const auto = card(body, t('rulesEnabled'), 'amb-rule-auto');
    const enabled = switchBox(auto.head, 'enabled', t('rulesEnabled'));
    const note = text(auto.box, 'p', '', 'amb-rule-note');
    const lists = text(auto.box, 'div', '', 'amb-rule-lists');
    const adder = text(auto.box, 'div', '', 'amb-rule-add');
    const entry = text(adder, 'input', '', 'amb-tag-search amb-rule-entry');
    entry.type = 'text';
    entry.autocomplete = 'off';
    entry.maxLength = 32768;
    entry.placeholder = t('pasteTerms');
    entry.setAttribute('aria-label', entry.placeholder);
    // A text box drops line breaks on paste: keep a pasted list a list.
    entry.onpaste = e => {
        const pasted = e.clipboardData?.getData('text');
        if (!pasted || !/[\r\n]/.test(pasted)) return;
        e.preventDefault();
        entry.setRangeText(pasted.split(/[\r\n]+/).map(s => s.trim()).filter(Boolean).join(', '),
            entry.selectionStart, entry.selectionEnd, 'end');
    };
    entry.onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };
    for (const level of levels) {
        const add = button(adder, t('addLevel', { level: t('rate_' + level) }), async () => {
            const words = [...new Set(entry.value.split(/[,，、\n\r]/).map(clean).filter(Boolean))];
            if (!words.length) return void entry.focus();
            if (await save((config, base) => { for (const word of words) assignTerm(config, base, word, level); })) {
                entry.value = '';
            }
        }, 'amb-rule-add-btn');
        add.dataset.level = level;
    }
    const tools = text(auto.box, 'div', '', 'amb-rule-tools');
    const builtinRow = text(tools, 'label', '', 'amb-rule-builtin');
    const builtin = switchBox(builtinRow, 'builtin', t('rulesBuiltin'));
    text(builtinRow, 'span', t('rulesBuiltin'));
    for (const reset of [false, true]) {
        const title = t(reset ? 'resetRules' : 'clearRules');
        button(tools, title, async () => {
            if (await anomalousConfirm(t(reset ? 'resetConfirm' : 'clearConfirm'), title, { modal: true })) {
                await save((config, base, defaults) => {
                    if (reset) Object.assign(config, defaults);
                    else for (const level of levels) config[level] = [];
                });
            }
        }, 'amb-text-btn');
    }

    const pick = card(body, t('pickTerms'), 'amb-rule-pick');
    text(pick.box, 'p', t('pickHint'), 'amb-rule-note');
    tagBrowser(view, { promptTags: new Set() }, { parent: pick.box, rateOnly: true });

    const status = text(foot, 'small', t('rulesLive'), 'amb-rule-status');
    status.setAttribute('role', 'status');
    button(foot, t('markDone'), () => dialog.close(), 'amb-gf-primary amb-gf-right');

    for (const input of [enabled, builtin]) {
        input.onchange = async () => {
            const { checked, name } = input;
            input.disabled = true;
            if (!await save(config => { config[name] = checked; })) input.checked = !checked;
            input.disabled = false;
        };
    }
    const save = ruleSession(view, state => {
        const { config, base } = state;
        enabled.disabled = builtin.disabled = false;
        enabled.checked = config.enabled;
        builtin.checked = config.builtin;
        auto.box.classList.toggle('is-paused', !config.enabled);
        note.textContent = t(config.enabled ? 'ruleNote' : 'rulesPaused');
        lists.replaceChildren();
        for (const level of levels) {
            const column = text(lists, 'div', '', 'amb-rule-column');
            column.dataset.level = level;
            const head = text(column, 'div', '', 'amb-rule-column-head');
            text(head, 'b', t('rate_' + level));
            const built = config.builtin ? base[level] : [];
            const off = word => config.blocked.includes(word) || levels.some(other => config[other].includes(word));
            const live = built.filter(word => !off(word)).length;
            text(head, 'small', t('termCount', { n: config[level].length + live }));
            const chips = text(column, 'div', '', 'amb-rule-terms');
            if (!config[level].length && !built.length) text(chips, 'small', t('noCustom'), 'amb-rule-empty');
            for (const word of config[level]) term(chips, word, { own: true, off: false, state, save });
            for (const word of built) term(chips, word, { own: false, off: off(word), state, save });
        }
    });
    dialog.showModal();
}
