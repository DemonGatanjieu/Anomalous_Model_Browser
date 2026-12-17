/** Settings, shield and Gallery open the same editor. All changes except visibility are server-side. */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { button, sheet } from './ui_filter_sheet.js';
import { anomalousConfirm } from './ui_dialog.js';
import { visibilityChoice } from './ui_visibility.js';
import { assignTerm, levels, ruleSession } from './ui_rule_state.js';
import { tagBrowser } from './ui_tag_browser.js';

export function galleryTags(view, picks, values) {
    for (const key of ['promptTags', 'tags']) picks[key] = new Set(values[key] || []);
    tagBrowser(view, picks, { manage: openRules });
}

function chooseWords() {
    const view = sheet(t('pickTerms'));
    view.dialog.classList.add('amb-rule-chooser');
    const promptTags = new Set();
    const save = tagBrowser(view, { promptTags }, { bulk: true });
    for (const level of levels) {
        button(view.foot, t('addLevel', { level: t('rate_' + level) }), async () => {
            if (!promptTags.size) return void (view.error.textContent = t('pickFirst'));
            if (await save((config, base) => {
                for (const word of promptTags) assignTerm(config, base, word, level);
            })) view.dialog.close();
        }, level === 'sensitive' ? 'amb-gf-right' : 'amb-gf-primary');
    }
    view.dialog.showModal();
}

export function openRules() {
    const view = sheet(t('rulesTitle'));
    const { dialog, body, foot } = view;
    dialog.classList.add('amb-rules');
    const visibility = text(body, 'label', '', 'amb-rule-row');
    text(visibility, 'b', t('visTitle'));
    visibility.append(visibilityChoice());
    const checkbox = (key, label) => {
        const row = text(body, 'label', '', 'amb-rule-row');
        text(row, 'b', t(label));
        const toggle = text(row, 'input');
        toggle.name = key;
        toggle.type = 'checkbox';
        toggle.disabled = true;
        toggle.onchange = async () => {
            const checked = toggle.checked;
            toggle.disabled = true;
            if (!await save(config => { config[key] = checked; })) toggle.checked = !checked;
            toggle.disabled = false;
        };
        return toggle;
    };
    const enabled = checkbox('enabled', 'rulesEnabled');
    const note = text(body, 'small');
    const builtin = checkbox('builtin', 'rulesBuiltin');
    const details = text(body, 'details', '', 'amb-rule-base');
    text(details, 'summary', t('inspectBase'));
    text(details, 'small', t('blockHint'));
    const defaults = text(details, 'div');
    const head = text(body, 'div', '', 'amb-gf-line');
    text(head, 'b', t('customTerms'));
    button(head, t('pickTerms'), chooseWords, 'amb-text-btn amb-gf-right');
    const entry = text(body, 'textarea', '', 'amb-rule-entry');
    entry.placeholder = t('pasteTerms');
    entry.setAttribute('aria-label', entry.placeholder);
    entry.rows = 2;
    entry.maxLength = 32768;
    const additions = text(body, 'div', '', 'amb-gf-line amb-add-terms');
    for (const level of levels) {
        button(additions, t('addLevel', { level: t('rate_' + level) }), async () => {
            const words = entry.value.split(/[,，\n\r]/).map(word => word.trim()).filter(Boolean);
            if (!words.length) { entry.focus(); return; }
            if (await save((config, base) => {
                for (const word of words) assignTerm(config, base, word.normalize('NFKC').toLowerCase().replace(/_/g, ' '), level);
            })) entry.value = '';
        });
    }
    const lists = text(body, 'div', '', 'amb-rule-lists');
    const status = text(foot, 'small', '', 'amb-rule-status');
    status.setAttribute('role', 'status');
    const save = ruleSession(view, state => {
        const { config, base } = state;
        status.textContent = t('rulesLive');
        enabled.disabled = builtin.disabled = false;
        enabled.checked = config.enabled;
        builtin.checked = config.builtin;
        note.textContent = t(config.enabled ? 'ruleNote' : 'rulesPaused');
        defaults.replaceChildren();
        lists.replaceChildren();
        for (const level of levels) {
            const label = t('rate_' + level);
            text(defaults, 'small', label);
            const group = text(defaults, 'div', '', 'amb-tag-list');
            for (const word of base[level]) {
                const blocked = config.blocked.includes(word);
                const chip = button(group, word, () => save(next => {
                    next.blocked = blocked ? next.blocked.filter(v => v !== word) : [...next.blocked, word];
                }));
                chip.setAttribute('aria-pressed', String(!blocked));
            }
            const column = text(lists, 'div', '', 'amb-rule-column');
            column.dataset.level = level;
            text(column, 'b', label + ' · ' + config[level].length);
            const chips = text(column, 'div', '', 'amb-tag-list');
            if (!config[level].length) text(chips, 'small', t('noCustom'));
            for (const word of config[level]) {
                const chip = text(chips, 'span', '', 'amb-tag-item');
                const other = levels.find(value => value !== level);
                const move = button(chip, '', () => save((next, base) => assignTerm(next, base, word, other)), 'amb-tag-choice');
                text(move, 'span', word);
                text(move, 'small', '⇄');
                move.title = t('moveTerm', { word, level: t('rate_' + other) });
                move.setAttribute('aria-label', move.title);
                const drop = button(chip, '×', () => save((next, base) => assignTerm(next, base, word, '')), 'amb-word-action');
                drop.setAttribute('aria-label', t('deleteTerm', { word }));
            }
        }
    });
    for (const reset of [false, true]) {
        const title = t(reset ? 'resetRules' : 'clearRules');
        button(foot, title, async () => {
            if (await anomalousConfirm(t(reset ? 'resetConfirm' : 'clearConfirm'), title, { modal: true })) {
                await save((config, base, defaults) => {
                    if (reset) Object.assign(config, defaults);
                    else for (const level of levels) config[level] = [];
                });
            }
        }, 'amb-text-btn');
    }
    button(foot, t('markDone'), () => dialog.close(), 'amb-gf-primary amb-gf-right');
    dialog.showModal();
}
