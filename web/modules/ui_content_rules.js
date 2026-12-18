/**
 * 「内容分级」: how pictures get their rating, opened from the shield, Settings and the Gallery filters.
 * Independent model-tag and Gallery prompt rules with one page per level. A scoped third page
 * (「手动遮挡」 / Manual rules) lists what you hid or blurred yourself per scope, whatever its
 * rating (ui_veil_page.js). The lists live on
 * the server and save the moment they change (ui_rule_state.js). How rated pictures then show is not
 * here: the shield and Settings own that, where its effect can be seen.
 */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { button, sheet } from './ui_filter_sheet.js';
import { anomalousConfirm } from './ui_dialog.js';
import { assignTerm, levels, ruleSession, rulesFor } from './ui_rule_state.js';
import { tagBrowser } from './ui_tag_browser.js';
import { veilPage } from './ui_veil_page.js';

export function galleryTags(view, picks, values, onPick) {
    for (const key of ['promptTags', 'tags']) picks[key] = new Set(values[key] || []);
    tagBrowser(view, picks, { manage: () => openRules(), onPick });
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

/** One search box and list per source, loaded only on the first visit. Reuse the dialog's save queue. */
function suggestions(view, panel, commit, level) {
    const pick = section(panel, '');
    const hint = text(pick.head, 'small', '');
    const slot = text(pick.box, 'div', '');
    const lists = new Map();
    return (scope, state, name) => {
        pick.head.querySelector('b').textContent = t(scope === 'models' ? 'pickModelTerms' : 'pickTerms');
        hint.textContent = t('pickHintLevel', { level: name });
        if (!lists.has(scope)) {
            const parent = document.createElement('div');
            const editor = { scope, level, save: change => commit(change, scope) };
            const update = tagBrowser(view, {}, { parent, editor });
            lists.set(scope, { parent, update });
        }
        const { parent, update } = lists.get(scope);
        if (slot.firstChild !== parent) slot.replaceChildren(parent);
        update(state);
    };
}

export function openRules({ scope: asked = 'gallery', start } = {}) {
    let scope = asked === 'models' ? 'models' : 'gallery'; // any other page reads the Gallery's rules
    const view = sheet(t('rulesTitle'));
    const { dialog, body, foot } = view;
    dialog.classList.add('amb-rules');
    const last = localStorage.getItem(TAB);
    let page = start === 'veil' ? start : levels.includes(last) ? last : levels[0];
    let state = null;
    const commit = ruleSession(view, next => { state = next; draw(); });
    const save = change => commit(change, scope);
    const drafts = new Map();
    const scopes = text(dialog, 'div', '', 'amb-rule-scopes');
    body.before(scopes);
    scopes.setAttribute('role', 'group');
    scopes.setAttribute('aria-label', t('rulesTitle'));
    for (const key of ['models', 'gallery']) {
        const choice = button(scopes, t(key === 'models' ? 'ruleModels' : 'ruleGallery'), () => {
            if (scope === key) return;
            drafts.set(scope, entry.value);
            scope = key;
            entry.value = drafts.get(scope) || '';
            body.scrollTop = 0;
            draw();
        });
        choice.dataset.scope = key;
    }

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
        const target = scope, submitted = entry.value;
        if (!await save((config, base) => { for (const word of words) assignTerm(config, base, word, level); })) return;
        if (scope === target && entry.value === submitted) entry.value = '';
        if (drafts.get(target) === submitted) drafts.delete(target);
    }, 'amb-rule-add-btn');
    entry.onkeydown = e => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        add.click();
    };
    const builtinPart = section(panel, t('ruleBuiltinTitle'));
    text(builtinPart.head, 'small', t('ruleBuiltinHint'));
    const builtinList = text(builtinPart.box, 'div', '', 'amb-rule-terms');
    const redrawPicks = suggestions(view, panel, commit, () => page);
    const veils = text(levelsBox, 'div', '', 'amb-rule-page amb-veil-page');
    veils.setAttribute('role', 'tabpanel');
    const veilsCtrl = veilPage(veils, view.signal, n => { tabButtons.veil.querySelector('small').textContent = n ? String(n) : ''; });

    const tools = text(body, 'div', '', 'amb-rule-tools');
    const builtinRow = text(tools, 'label', '', 'amb-rule-builtin');
    const builtin = switchBox(builtinRow, 'builtin', t('rulesBuiltin'));
    text(builtinRow, 'span', t('rulesBuiltin'));
    for (const reset of [false, true]) {
        const title = t(reset ? 'resetRules' : 'clearRules');
        button(tools, title, async () => {
            const target = scope;
            const name = t(target === 'models' ? 'ruleModels' : 'ruleGallery');
            if (await anomalousConfirm(t(reset ? 'resetConfirm' : 'clearConfirm', { name }), title, { modal: true })) {
                await commit((config, base, defaults) => {
                    if (reset) Object.assign(config, defaults);
                    else for (const level of levels) config[level] = [];
                }, target);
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
            if (!await save(config => { config[name] = checked; }) && !view.signal.aborted) draw();
        };
    }

    function show(level) {
        page = level;
        if (level !== 'veil') {
            try { localStorage.setItem(TAB, level); } catch { /* this session only */ }
        }
        draw();
    }
    function draw() {
        const models = scope === 'models';
        for (const choice of scopes.children) choice.setAttribute('aria-pressed', String(choice.dataset.scope === scope));
        const title = t(models ? 'ruleModelEnabled' : 'rulesEnabled');
        auto.head.querySelector('h3').textContent = title;
        enabled.setAttribute('aria-label', title);
        levelsBox.dataset.level = page;
        for (const level of pages) {
            tabButtons[level].setAttribute('aria-selected', String(level === page));
            tabButtons[level].tabIndex = level === page ? 0 : -1;
        }
        // The words' page and its tools, or the hidden-and-blurred page (scoped to models or gallery).
        auto.box.hidden = panel.hidden = tools.hidden = page === 'veil';
        veils.hidden = page !== 'veil';
        veilsCtrl.setScope(scope, page === 'veil');
        if (page === 'veil') return;
        const name = t('rate_' + page);
        say.textContent = t(models ? 'ruleModelSay' : 'ruleSay', { level: name });
        add.textContent = t('addLevel', { level: name });
        if (!state) return;
        const current = rulesFor(state, scope);
        const { config, base } = current;
        enabled.disabled = builtin.disabled = false;
        enabled.checked = config.enabled;
        builtin.checked = config.builtin;
        dialog.classList.toggle('is-paused', !config.enabled);
        note.textContent = t(config.enabled ? models ? 'ruleModelNote' : 'ruleNote' : 'rulesPaused');
        redrawPicks(scope, current, name);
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
    draw();
    dialog.showModal();
}
