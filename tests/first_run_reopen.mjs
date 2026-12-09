// The first-run welcome card (ui_first_run.js) goes away for good only on "Browse first" (or its ×): a click
// on the scrim or Esc only tucks it away, keeping a half-typed key, and it comes back on the next visit to
// Home. Settings' "First-time setup" (showFirstRun) opens it again even after "Browse first" (#33: one stray
// click beside the card hid it for good, with no way back). The real module and first_run_state.js are
// loaded; the DOM, fetch and the other imports are small stand-ins.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { describeFirstRun } from '../web/modules/first_run_state.js';

class Text {
    constructor(text) { this.textContent = String(text); this.parentNode = null; }
}

class El {
    constructor(tag) {
        this.tagName = tag.toUpperCase();
        this.children = [];
        this.parentNode = null;
        this.listeners = {};
        this.dataset = {};
        this.attributes = {};
        this.style = {};
        this.names = new Set();
        this.ownText = '';
        this.id = '';
        this.value = '';
        this.open = false;
        const names = this.names;
        this.classList = {
            add: (...items) => items.forEach(item => names.add(item)),
            remove: (...items) => items.forEach(item => names.delete(item)),
            toggle: (item, force) => ((force ?? !names.has(item)) ? names.add(item) : names.delete(item)),
            contains: item => names.has(item),
        };
    }
    set className(value) { this.names.clear(); String(value).split(/\s+/).filter(Boolean).forEach(item => this.names.add(item)); }
    get className() { return [...this.names].join(' '); }
    set textContent(value) { this.children = []; this.ownText = String(value); }
    get textContent() { return this.ownText + this.children.map(child => child.textContent).join(''); }
    get isConnected() {
        let node = this;
        while (node.parentNode) node = node.parentNode;
        return node === document.body;
    }
    append(...nodes) {
        for (const item of nodes) {
            const node = typeof item === 'string' ? new Text(item) : item;
            node.remove?.();
            node.parentNode = this;
            this.children.push(node);
        }
    }
    replaceChildren(...nodes) {
        this.children.forEach(child => { child.parentNode = null; });
        this.children = [];
        this.append(...nodes);
    }
    remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter(child => child !== this);
        this.parentNode = null;
    }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    getAttribute(name) { return this.attributes[name] ?? null; }
    addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
    dispatch(type, event = {}) {
        event.target ??= this;
        (this.listeners[type] || []).forEach(listener => listener(event));
    }
    click() { this.onclick?.({ target: this }); this.dispatch('click'); }
    focus() {}
    matches(selector) {
        return selector.split(',').map(part => part.trim()).some((part) => {
            if (part.includes('[')) return false;
            if (part.startsWith('#')) return this.id === part.slice(1);
            if (part.startsWith('.')) return part.slice(1).split('.').every(name => this.names.has(name));
            return this.tagName === part.toUpperCase();
        });
    }
    querySelectorAll(selector) {
        const found = [];
        const walk = (node) => {
            for (const child of node.children) {
                if (!(child instanceof El)) continue;
                if (child.matches(selector)) found.push(child);
                walk(child);
            }
        };
        walk(this);
        return found;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

const windowListeners = {};
globalThis.window = { addEventListener: (type, listener) => { (windowListeners[type] ||= []).push(listener); } };
globalThis.document = { body: new El('body'), createElement: tag => new El(tag), querySelector: selector => document.body.querySelector(selector) };
globalThis.requestAnimationFrame = callback => callback();
const stored = new Map();
globalThis.localStorage = {
    getItem: key => (stored.has(key) ? stored.get(key) : null),
    setItem: (key, value) => stored.set(key, String(value)),
    removeItem: key => stored.delete(key),
};
const saved = [];
const answers = {
    '/anomalous/last_scan': {},
    '/anomalous/scan_summary': { total: 3, new: 3, matched: 0, unmatched: 0 },
    '/anomalous/config': { has_api_key: false },
};
globalThis.fetch = async (url, init) => {
    if (url === '/anomalous/save_config') saved.push(JSON.parse(init.body));
    const data = url === '/anomalous/save_config' ? { status: 'ok' } : answers[url];
    return { ok: true, status: 200, json: async () => data };
};

let source = await fs.readFile(new URL('../web/modules/ui_first_run.js', import.meta.url), 'utf8');
source = source.replace(/^import .*;\r?\n/gm, '').replace("new URL('../assets/home_models.webp', import.meta.url).href", "'emblem.webp'");
source = 'const { t, describeFirstRun, failureWords, isScanRunning, startScan, resultLine, startSpotlightTour, pickModelFiles, openSettingsPage, showWorkbenchToast, comfyDialogOpen } = globalThis.firstRunHost;\n' + source;
globalThis.firstRunHost = {
    t: key => key,
    describeFirstRun,
    failureWords: value => value,
    isScanRunning: () => false,
    startScan: async () => null,
    resultLine: () => '',
    startSpotlightTour() {},
    pickModelFiles() {},
    openSettingsPage() {},
    showWorkbenchToast() {},
    comfyDialogOpen: () => false,
};
const { renderFirstRun, showFirstRun } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

const HIDDEN = 'anomalous_first_run_hidden';
const modal = new El('div');
modal.classList.add('visible');
const container = new El('div');
container.id = 'anomalous-container';
modal.append(container);
document.body.append(modal);
const owner = { modal, currentShellPage: () => 'home', openScanPage() {} };
const card = () => container.querySelector('#anomalous-first-run-host');
const keyBox = () => card().querySelector('.anomalous-first-run-key-input');
const pressEscape = () => (windowListeners.keydown || []).forEach(listener => listener({ key: 'Escape', target: document.body }));
const clickScrim = () => card().dispatch('click', { target: card() });

// Nothing scanned yet: the welcome card opens on Home.
await renderFirstRun(owner);
assert.ok(card(), 'opens on first visit');
assert.ok(card().classList.contains('anomalous-first-run-overlay'));

// The key box is opened and a key half typed; a click inside the card does not close it.
const details = card().querySelector('.anomalous-first-run-key');
details.open = true;
details.ontoggle();
keyBox().value = 'half-typed-key';
keyBox().dispatch('input');
card().dispatch('click', { target: card().querySelector('.anomalous-first-run-title') });
assert.ok(card(), 'a click inside the card keeps it');

// A click on the scrim only tucks it away: no lasting mark, and the next visit to Home brings it back
// with the key box open and the draft in it.
clickScrim();
assert.equal(card(), null, 'the scrim tucks it away');
assert.equal(localStorage.getItem(HIDDEN), null, 'the scrim never hides it for good');
await renderFirstRun(owner);
assert.ok(card(), 'back on the next visit to Home');
assert.equal(card().querySelector('.anomalous-first-run-key').open, true);
assert.equal(keyBox().value, 'half-typed-key', 'the draft is kept');

// Esc: the same.
pressEscape();
assert.equal(card(), null, 'Esc tucks it away');
assert.equal(localStorage.getItem(HIDDEN), null, 'Esc never hides it for good');
await renderFirstRun(owner);
assert.equal(keyBox().value, 'half-typed-key');

// Saving the key empties the draft.
card().querySelector('.anomalous-first-run-btn.is-strong').click();
await new Promise(resolve => setTimeout(resolve, 0));
assert.deepEqual(saved, [{ api_key: 'half-typed-key' }]);
clickScrim();
await renderFirstRun(owner);
assert.equal(keyBox().value, '', 'a saved key leaves no draft behind');

// "Browse first": closed for good, it no longer opens on its own ...
card().querySelector('.anomalous-first-run-later').click();
assert.equal(card(), null);
assert.equal(localStorage.getItem(HIDDEN), '1', '"Browse first" hides it for good');
await renderFirstRun(owner);
assert.equal(card(), null, 'no longer opens on its own');

// ... but Settings' "First-time setup" still opens it, without undoing that choice.
const settingsTabs = await import('../web/modules/settings_tabs.js');
globalThis.settingsHost = { ...settingsTabs, showFirstRun, translate: key => key, openRepoPage() {},
    sandboxGroup: () => new El('section'), translationGroup: () => new El('section'), renderPackUsage: () => new El('section'),
    putBackOnOpen: () => false, checkOnOpen: () => false };
let settingsSource = await fs.readFile(new URL('../web/modules/ui_settings_page.js', import.meta.url), 'utf8');
settingsSource = settingsSource.replace(/^import \{([^}]+)\} from .*;\r?$/gm,
    (_, names) => 'const {' + names + '} = globalThis.settingsHost;');
const { openSettingsPage } = await import('data:text/javascript;base64,' + Buffer.from(settingsSource).toString('base64'));
document.getElementById = id => document.body.querySelector('#' + id);
let page = 'settings';
Object.assign(owner, { settingsPanel: new El('div'), hideAllPanels() {}, goTo: next => { page = next; },
    currentShellPage: () => page });
openSettingsPage(owner, { tab: 'tools' });
const helpTab = owner.settingsPanel.querySelectorAll('button').find(node => node.getAttribute('role') === 'tab'
    && node.textContent === settingsTabs.SETTINGS_TABS.find(tab => tab.id === 'help').labelKey);
assert.equal(helpTab.getAttribute('aria-selected'), 'false');
helpTab.click();
assert.equal(owner.settingsTab, 'help');
const label = owner.settingsPanel.querySelectorAll('span').find(node => node.textContent === 'settingsFirstRun');
assert.ok(label, 'Backup & Help contains First-time setup');
let row = label.parentNode;
while (row && !row.querySelector('button')) row = row.parentNode;
assert.ok(row && row !== owner.settingsPanel, 'the setting has an action');
row.querySelector('button').click();
await new Promise(resolve => setImmediate(resolve));
assert.equal(page, 'home');
assert.ok(card(), 'the reopen entry still opens it');
assert.equal(localStorage.getItem(HIDDEN), '1');
pressEscape();
assert.equal(card(), null);
await renderFirstRun(owner);
assert.equal(card(), null, 'after "Browse first", tucking it away does not bring it back on its own');

// The × does what "Browse first" does.
stored.clear();
await renderFirstRun(owner);
card().querySelector('.anomalous-first-run-close').click();
assert.equal(localStorage.getItem(HIDDEN), '1', 'the × hides it for good');

console.log('first_run_reopen: ok');
