/**
 * 「内容分级」: how pictures get their rating, opened from the shield, Settings and the Gallery filters.
 * A switch for rating from prompts, then one page per level (「敏感」, 「R18+」): your words, the
 * built-in words and words picked from the Gallery, each page edited on its own. A third page lists
 * what you hid or blurred yourself, whatever its rating (ui_veil_page.js). The lists live on
 * the server and save the moment they change (ui_rule_state.js). How rated pictures then show is not
 * here: the shield and Settings own that, where its effect can be seen.
 */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { button, sheet } from './ui_filter_sheet.js';
import { anomalousConfirm } from './ui_dialog.js';
import { assignTerm, levels, ruleSession } from './ui_rule_state.js';
import { tagBrowser } from './ui_tag_browser.js';
import { veilPage } from './ui_veil_page.js';

export function galleryTags(view, picks, values, onPick) {
    for (const key of ['promptTags', 'tags']) picks[key] = new Set(values[key] || []);
    tagBrowser(view, picks, { manage: openRules, onPick });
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

/** One word on a page: your own words come off with ×; a built-in word turns off and on with a click. */
function term(parent, word, { own, off, level, save }) {
    const chip = text(parent, 'span', '', 'amb-rule-term');
    chip.classList.toggle('is-builtin', !own);
    chip.classList.toggle('is-off', off);
    if (own) {
        text(chip, 'span', word, 'amb-rule-word');
        const drop = button(chip, '×', () => save((config, base) => assignTerm(config, base, word, '')), 'amb-rule-x');
        drop.setAttribute('aria-label', t('deleteTerm', { word }));
        drop.title = drop.getAttribute('aria-label');
        return;
    }
    // Back on also takes it out of the other level's list, if it was moved there.
    const flip = button(chip, word, () => save((config, base) => assignTerm(config, base, word, off ? level : '')), 'amb-rule-word');
    flip.title = t(off ? 'termBuiltinOff' : 'termBuiltin', { word });
}

function section(parent, title) {
    const box = text(parent, 'div', '', 'amb-rule-part');
    const head = text(box, 'div', '', 'amb-rule-part-head');
    text(head, 'b', title);
    return { box, head };
}

const TAB = 'amb-rule-tab';
const pages = [...levels, 'veil'];

/** `start`: the page to open on ("veil" from a hide's toast); else the one open last time. */
export function openRules(start) {
    const view = sheet(t('rulesTitle'));
    const { dialog, body, foot } = view;
    dialog.classList.add('amb-rules');
    const last = start || localStorage.getItem(TAB);
    let page = pages.includes(last) ? last : levels[0];
    let state = null;

    const auto = card(body, t('rulesEnabled'), 'amb-rule-auto');
    const enabled = switchBox(auto.head, 'enabled', t('rulesEnabled'));
    const note = text(auto.box, 'p', '', 'amb-rule-note');

    // One page per level, each edited on its own.
    const levelsBox = text(body, 'section', '', 'amb-rule-levels');
    const tabs = text(levelsBox, 'div', '', 'amb-rule-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', t('rulesTitle'));
    const panel = text(levelsBox, 'div', '', 'amb-rule-page');
    panel.setAttribute('role', 'tabpanel');
    const tabButtons = {};
    for (const level of pages) {
        const tab = button(tabs, '', () => show(level), 'amb-rule-tab');
        tab.setAttribute('role', 'tab');
        tab.dataset.level = level;
        text(tab, 'b', t(level === 'veil' ? 'veilTab' : 'rate_' + level));
        text(tab, 'small', '');
        tabButtons[level] = tab;
    }
    tabs.onkeydown = e => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const next = pages[(pages.indexOf(page) + step + pages.length) % pages.length];
        show(next);
        tabButtons[next].focus();
    };
    const say = text(panel, 'p', '', 'amb-rule-note amb-rule-say');
    const own = section(panel, t('ruleOwn'));
    const ownList = text(own.box, 'div', '', 'amb-rule-terms');
    const adder = text(own.box, 'div', '', 'amb-rule-add');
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
    const add = button(adder, '', async () => {
        const words = [...new Set(entry.value.split(/[,，、\n\r]/).map(clean).filter(Boolean))];
        if (!words.length) return void entry.focus();
        const level = page;
        if (await save((config, base) => { for (const word of words) assignTerm(config, base, word, level); })) entry.value = '';
    }, 'amb-rule-add-btn');
    entry.onkeydown = e => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        add.click();
    };
    const builtinPart = section(panel, t('ruleBuiltinTitle'));
    text(builtinPart.head, 'small', t('ruleBuiltinHint'));
    const builtinList = text(builtinPart.box, 'div', '', 'amb-rule-terms');
    const pick = section(panel, t('pickTerms'));
    const pickHint = text(pick.head, 'small', '');
    const redrawPicks = tagBrowser(view, { promptTags: new Set() }, { parent: pick.box, rateOnly: true, level: () => page });
    const veils = text(levelsBox, 'div', '', 'amb-rule-page amb-veil-page');
    veils.setAttribute('role', 'tabpanel');
    veilPage(veils, view.signal, n => { tabButtons.veil.querySelector('small').textContent = n ? String(n) : ''; });

    const tools = text(body, 'div', '', 'amb-rule-tools');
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

    function show(level) {
        page = level;
        try { localStorage.setItem(TAB, level); } catch { /* this session only */ }
        draw();
        if (page !== 'veil') redrawPicks();
    }
    function draw() {
        levelsBox.dataset.level = page;
        for (const level of pages) {
            tabButtons[level].setAttribute('aria-selected', String(level === page));
            tabButtons[level].tabIndex = level === page ? 0 : -1;
        }
        // The words' page and its tools, or the hidden-and-blurred page.
        panel.hidden = tools.hidden = page === 'veil';
        veils.hidden = page !== 'veil';
        if (page === 'veil') return;
        const name = t('rate_' + page);
        say.textContent = t('ruleSay', { level: name });
        add.textContent = t('addLevel', { level: name });
        pickHint.textContent = t('pickHintLevel', { level: name });
        if (!state) return;
        const { config, base } = state;
        const blocked = word => config.blocked.includes(word) || levels.some(other => config[other].includes(word));
        for (const level of levels) {
            const live = config.builtin ? base[level].filter(word => !blocked(word)).length : 0;
            tabButtons[level].querySelector('small').textContent = t('termCount', { n: config[level].length + live });
        }
        ownList.replaceChildren();
        if (!config[page].length) text(ownList, 'small', t('ruleOwnEmpty'), 'amb-rule-empty');
        for (const word of config[page]) term(ownList, word, { own: true, off: false, save });
        builtinPart.box.hidden = !config.builtin;
        builtinList.replaceChildren();
        for (const word of base[page]) term(builtinList, word, { own: false, off: blocked(word), level: page, save });
    }
    const save = ruleSession(view, next => {
        state = next;
        enabled.disabled = builtin.disabled = false;
        enabled.checked = next.config.enabled;
        builtin.checked = next.config.builtin;
        dialog.classList.toggle('is-paused', !next.config.enabled);
        note.textContent = t(next.config.enabled ? 'ruleNote' : 'rulesPaused');
        draw();
    });
    draw();
    dialog.showModal();
}
