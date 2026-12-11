// node tests/copilot_fullscreen.mjs — the co-pilot's full screen is the person's choice and it stays: remembered
// (copilot_view.js) across opening, another task, a new task, a task read again after it ended; only Back to the
// edge or asking to see nodes on the canvas docks it; and a new task does not go off to the desktop window while
// working full screen (ui_ai_float.js deskFirst); AMB's window opened from anywhere puts it away, full screen too. The real modules run; only their host and UI neighbours are stand-ins.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as view from '../web/modules/copilot_view.js';

// --- the remembered choice --------------------------------------------------------------------------------------
const memory = () => {
    const data = new Map();
    return { getItem: key => (data.has(key) ? data.get(key) : null), setItem: (key, value) => data.set(key, String(value)), data };
};
const store = memory();
assert.equal(view.copilotView(store), 'dock', 'nothing chosen yet: docked');
view.rememberCopilotView('cover', store);
assert.equal(view.copilotView(store), 'cover');
assert.ok(view.coversWindow(store));
view.rememberCopilotView('anything else', store);
assert.equal(view.copilotView(store), 'dock', 'only cover or dock are kept');
store.setItem('anomalous_copilot_view', 'garbage');
assert.equal(view.copilotView(store), 'dock');
const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
assert.equal(view.copilotView(broken), 'dock', 'a store that cannot be read: docked, no error');
assert.doesNotThrow(() => view.rememberCopilotView('cover', broken));

// --- a page just big enough for the co-pilot ------------------------------------------------------------------
class Element {
    constructor(tag) {
        Object.assign(this, { tagName: String(tag).toUpperCase(), children: [], dataset: {}, style: {}, attributes: {}, hidden: false, textContent: '',
            parentElement: null, scrollTop: 0, scrollHeight: 0, clientHeight: 0, title: '', value: '', type: '', id: '', onclick: null });
        const names = new Set();
        this.classList = {
            add: (...list) => list.forEach(name => names.add(name)), remove: (...list) => list.forEach(name => names.delete(name)),
            toggle: (name, on = !names.has(name)) => { if (on) names.add(name); else names.delete(name); return on; },
            contains: name => names.has(name),
        };
        Object.defineProperty(this, 'className', { get: () => [...names].join(' '), set: (text) => { names.clear(); String(text).split(/\s+/).filter(Boolean).forEach(name => names.add(name)); } });
    }
    get isConnected() { let node = this; while (node.parentElement) node = node.parentElement; return node === document.documentElement; }
    get firstChild() { return this.children[0] || null; }
    get lastChild() { return this.children.at(-1) || null; }
    append(...items) { for (const item of items) if (item && typeof item === 'object') { item.parentElement?.removeChild?.(item); item.parentElement = this; this.children.push(item); } }
    prepend(item) { this.append(item); this.children.unshift(this.children.pop()); }
    after() {}
    removeChild(item) { this.children = this.children.filter(child => child !== item); item.parentElement = null; }
    remove() { this.parentElement?.removeChild(this); }
    replaceChildren(...items) { this.children.forEach((child) => { child.parentElement = null; }); this.children = []; this.append(...items); }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    getAttribute(name) { return this.attributes[name] ?? null; }
    addEventListener() {}
    removeEventListener() {}
    getBoundingClientRect() { return { left: 0, top: 0, width: 1536, height: 760 }; }
    scrollTo() {}
    focus() {}
    closest() { return null; }
    querySelectorAll(selector) {
        return this.children.flatMap(child => [
            ...(child.tagName === selector.toUpperCase() ? [child] : []), ...child.querySelectorAll(selector),
        ]);
    }
    querySelector(selector) {
        const name = String(selector).split('.').pop();
        const walk = node => node.children.flatMap(child => (child instanceof Element ? [child, ...walk(child)] : []));
        return walk(this).find(node => node.classList.contains(name)) || null;
    }
}
const documentElement = new Element('html');
const body = new Element('body');
const panel = new Element('div');
panel.className = 'graph-canvas-panel';
documentElement.append(body);
body.append(panel);
globalThis.document = { documentElement, body, createElement: tag => new Element(tag), querySelector: selector => (selector === '.graph-canvas-panel' ? panel : null),
    addEventListener() {}, activeElement: null };
const windowHeard = {};
globalThis.window = { innerWidth: 1536, innerHeight: 760, addEventListener: (type, listener) => (windowHeard[type] ||= []).push(listener) };
globalThis.requestAnimationFrame = () => 0;
const local = memory();
globalThis.localStorage = local;

// Everything the modules import, as stand-ins: what a test names below, else something that takes any call quietly.
function anything() {
    const target = function stub() {};
    return new Proxy(target, {
        get: (_, key) => {
            if (key === 'then') return undefined;
            if (key === Symbol.iterator) return function* none() {};
            if (key === Symbol.toPrimitive) return () => '';
            if (key === 'length') return 0;
            return anything();
        },
        apply: () => anything(),
        set: () => true,
    });
}
const calls = { shown: [], copied: 0, folded: 0, stream: null };
const tasks = { a: { id: 'a', title: 'A', steps: [] }, b: { id: 'b', title: 'B', steps: [] } };
const parts = {
    './locales.js': { translate: key => key, resolveLocale: () => 'en' },
    './copilot_view.js': view,
    './ai_task_title.js': { taskTitle: task => task?.title || '' },
    './ai_task_cache.js': { fetchTasks: async () => Object.values(tasks), keptTask: id => tasks[id] || null, readTask: async id => tasks[id] || null,
        keptEntries: () => new Map(), missingEntries: async () => null, postTask: async () => {} },
    './copilot_events.js': { beatOf: () => ({ kind: 'done' }), pictureCount: () => 0, pictureRounds: () => [], taskEvents: () => [], turnOf: () => null },
    './ai_task_view.js': { taskState: () => 'done' },
    './ui_ai_icons.js': { icon: () => new Element('i') },
    './ui_ai_message.js': { messageBox: () => new Element('div'), updateMessageBox() {} },
    './ui_ai_float.js': { floatAiTask: () => { calls.folded++; }, popOutAiCard: async () => false, setAiFloatCopilotOpen() {}, startAiFloat() {} },
    './ui_ai_float_pip.js': { supportsDesktopPip: () => true, isDesktopPipOpen: () => false },
    './ui_ai_canvas_hand.js': { frontTab: () => ({ name: 'canvas' }) },
    './ui_copilot_glow.js': { showNodes: (ids, covered) => calls.shown.push({ ids, covered }), glowNodes() {} },
    './ui_copilot_stream.js': { drawStream: (stream, events, ctx) => { calls.stream = ctx; }, givenLine: () => null },
    './ui_copilot_tasks.js': { drawTaskRail() {}, taskListRows: () => [] },
    './ui_copilot_lens.js': { drawPrivacyButton() {}, lensBar: () => null, makeLens: () => null, openPrivacyMenu() {} },
    './ui_ai_float_parts.js': { copyHandLine: async () => { calls.copied++; return { ok: true }; } },
};
globalThis.__copilotHost = from => new Proxy(parts[from] || {}, { get: (own, key) => (key in own ? own[key] : anything()) });

/** A module of web/modules with its imports taken from the host above (dynamic imports are left alone, unused here). */
async function load(file) {
    let source = await fs.readFile(new URL(`../web/modules/${file}`, import.meta.url), 'utf8');
    source = source.replace(/^import\s*\{([^}]*)\}\s*from\s*'([^']+)';\r?\n/gm,
        (_, names, from) => `const {${names.replace(/\s+as\s+/g, ': ')}} = globalThis.__copilotHost(${JSON.stringify(from)});\n`);
    assert.ok(!/^import /m.test(source), `${file}: every import is a stand-in`);
    return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
}

let gatesWindow;
parts['./ui_ai_connect.js'] = { aiWindow: (title, body) => { gatesWindow = { title, body }; } };
parts['./ui_ai_art.js'] = { art: () => new Element('img') };
parts['./ui_ai_darkroom.js'] = { darkroomPart: () => new Element('section') };
parts['./ui_ai_gate.js'] = await load('ui_ai_gate.js');
const copilot = await load('ui_copilot.js');
const root = () => body.children.find(node => node.id === 'anomalous-copilot') || panel.children.find(node => node.id === 'anomalous-copilot');
const where = () => ({ cover: root().classList.contains('is-cover'), onPage: root().parentElement === body, saved: local.getItem('anomalous_copilot_view') });
const grow = () => root().querySelector('.is-grow');

// Docked by default, in the canvas's panel.
await copilot.openCopilot('a');
assert.deepEqual(where(), { cover: false, onPage: false, saved: null });
const originalFetch = globalThis.fetch;
try {
    globalThis.fetch = async url => {
        assert.equal(url, '/anomalous/ai_gates');
        return { json: async () => ({ level: 'balanced' }) };
    };
    root().querySelector('.anomalous-copilot-switch').onclick();
    const menu = root().querySelector('.anomalous-copilot-menu');
    assert.equal(menu.hidden, false);
    await menu.querySelectorAll('button').find(node => node.textContent === 'aiGates').onclick();
    assert.equal(menu.hidden, true);
    assert.equal(gatesWindow.title, 'aiGates');
    const levels = gatesWindow.body.querySelectorAll('button').filter(node => node.dataset.level);
    assert.deepEqual(levels.map(node => node.dataset.level), ['careful', 'balanced', 'free']);
    assert.equal(levels.find(node => node.getAttribute('aria-checked') === 'true').dataset.level, 'balanced');
} finally {
    globalThis.fetch = originalFetch;
}
assert.equal(grow().hidden, false, 'Full screen is offered');
// Full screen: on the page itself, remembered.
grow().onclick();
assert.deepEqual(where(), { cover: true, onPage: true, saved: 'cover' });
assert.equal(grow().attributes['aria-pressed'], 'true');
// Another task, a new one, closing and opening again, the task read again after it ended: still full screen.
await copilot.openCopilot('b');
assert.deepEqual(where(), { cover: true, onPage: true, saved: 'cover' }, 'another task');
await copilot.openCopilot(null);
assert.deepEqual(where(), { cover: true, onPage: true, saved: 'cover' }, 'a new task');
copilot.closeCopilot();
tasks.a.ended = 1_800_000_000;
await copilot.openCopilot('a');
assert.deepEqual(where(), { cover: true, onPage: true, saved: 'cover' }, 'opened again on an ended task');
// Back to the edge: docked, remembered.
grow().onclick();
assert.deepEqual(where(), { cover: false, onPage: false, saved: 'dock' });
// Full screen again, then "Show on canvas" on the AI's nodes: the canvas must be seen, so it docks (remembered) first.
grow().onclick();
calls.stream.showNodes([7, 8]);
assert.deepEqual(where(), { cover: false, onPage: false, saved: 'dock' }, 'seeing nodes docks it');
assert.deepEqual(calls.shown.at(-1).ids, [7, 8]);
assert.ok(calls.shown.at(-1).covered > 0, 'the nodes are brought into the part the docked co-pilot leaves free');
// A page opened later starts as the person left it.
local.setItem('anomalous_copilot_view', 'cover');
copilot.closeCopilot();
await copilot.openCopilot('b');
assert.deepEqual(where(), { cover: true, onPage: true, saved: 'cover' }, 'reopened: as remembered');
copilot.closeCopilot();

// --- AMB's window and the co-pilot: one gives way to the other, full screen too ----------------------------------
let browserClosed = 0;
const shownPages = [];
let browserVisible = false;
let currentPage = 'home';
const fakeBrowser = {
    modal: { classList: { contains: name => name === 'visible' && browserVisible } },
    currentShellPage: () => currentPage,
    pageDisplayName: page => ({ home: 'Home', ai: 'AI' }[page] || ''),
    close: () => { browserClosed++; browserVisible = false; },
    show: opts => { shownPages.push(opts?.page || ''); browserVisible = true; },
};
copilot.watchCopilot(() => fakeBrowser);
assert.equal(windowHeard['anomalous-browser-open']?.length, 1, 'listening for AMB\'s window');
browserVisible = true;
currentPage = 'home';
await copilot.openCopilot('a');
assert.equal(browserClosed, 1, 'the co-pilot opening puts AMB\'s window away');
assert.deepEqual([where().cover, root().hidden], [true, false]);
const backBtn = () => root().querySelector('.anomalous-copilot-back-amb');
const closeBtn = () => root().querySelector('.is-close');
assert.equal(backBtn().hidden, false, 'full screen shows top-left return pill');
assert.equal(backBtn().querySelector('.anomalous-copilot-back-amb-words').textContent, 'copilotBackToPage');
assert.equal(closeBtn().title, 'copilotCloseToCanvas', 'close button clarifies it returns to the canvas');
// Switching tasks inside full screen keeps the remembered AMB return page.
await copilot.openCopilot('b');
assert.equal(backBtn().hidden, false);
backBtn().onclick();
assert.equal(root().hidden, true, 'clicking return pill closes co-pilot');
assert.deepEqual(shownPages, ['home'], 'clicking return pill restores the previous AMB page');
// Opening full screen directly from the canvas (AMB closed) still offers Back to AMB (-> ai).
browserVisible = false;
await copilot.openCopilot(null);
assert.equal(backBtn().hidden, false, 'full screen without prior AMB still offers Back to AMB');
assert.equal(backBtn().querySelector('.anomalous-copilot-back-amb-words').textContent, 'copilotBackToAmb');
backBtn().onclick();
assert.deepEqual(shownPages, ['home', 'ai'], 'direct full screen Back to AMB opens the AI page');
// Closing with × goes back to canvas without reopening AMB.
browserVisible = true;
currentPage = 'ai';
await copilot.openCopilot('a');
closeBtn().onclick();
assert.equal(root().hidden, true);
assert.equal(shownPages.length, 2, 'closing with × stays on canvas and does not reopen AMB');
await copilot.openCopilot('a');
windowHeard['anomalous-browser-open'][0]();
assert.equal(root().hidden, true, 'AMB\'s window opening (a page asked from the co-pilot, say): the full-screen co-pilot is gone at once');
assert.equal(local.getItem('anomalous_copilot_view'), 'cover', 'full screen still remembered for the next opening');
windowHeard['anomalous-browser-open'][0]();
assert.equal(root().hidden, true, 'closed already: nothing more');

// --- a new task while working full screen stays here, not in the desktop window ------------------------------
const card = await load('ui_ai_float.js');
local.setItem('anomalous_copilot_view', 'cover');
assert.equal(await card.deskFirst({ id: 'new', title: 'New' }).catch(error => `went on: ${error.message}`), false, 'full screen: the co-pilot shows the new task');
assert.equal(calls.copied, 0, 'nothing copied, no window asked for');
local.setItem('anomalous_copilot_view', 'dock');
await card.deskFirst({ id: 'new2', title: 'New 2' }).catch(() => {}); // goes on to the card, past what this page stands in for
assert.equal(calls.copied, 1, 'docked: the first step goes to the desktop window as before (its line copied first)');

console.log('copilot_fullscreen ok');
