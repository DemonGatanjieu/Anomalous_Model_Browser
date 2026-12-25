// node tests/copilot_places.mjs — the one co-pilot and its two places: while AMB's window is open it is that window's AI
// page, whoever opens a task; with the window closed it is docked beside the canvas. Bigger goes to the page on the same
// task, "beside the canvas" and nodes asked to be seen come back; AMB's window opened from anywhere puts the docked one
// away. The real modules run; only their host and UI neighbours are stand-ins.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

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
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };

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
const calls = { shown: [], folded: 0, stream: null };
const tasks = { a: { id: 'a', title: 'A', steps: [] }, b: { id: 'b', title: 'B', steps: [] } };
const parts = {
    './ui_dom.js': await import('../web/modules/ui_dom.js'),
    './locales.js': { translate: key => key, resolveLocale: () => 'en' },
    './ai_task_title.js': { taskTitle: task => task?.title || '' },
    './ai_task_cache.js': { fetchTasks: async () => Object.values(tasks), keptTask: id => tasks[id] || null, readTask: async id => tasks[id] || null,
        keptEntries: () => new Map(), missingEntries: async () => null, postTask: async () => {} },
    './copilot_events.js': { beatOf: () => ({ kind: 'done' }), pictureCount: () => 0, pictureRounds: () => [], taskEvents: () => [], turnOf: () => null },
    './ai_task_view.js': { taskState: () => 'done' },
    './ui_ai_icons.js': { icon: () => new Element('i') },
    './ui_ai_message.js': { messageBox: () => new Element('div'), updateMessageBox() {} },
    './ui_ai_float.js': { floatAiTask: () => { calls.folded++; }, popOutAiCard: async () => false, setAiFloatCopilotOpen() {}, startAiFloat() {} },
    './ui_ai_float_pip.js': { supportsDesktopPip: () => true, isDesktopPipOpen: () => false },
    './ui_copilot_glow.js': { showNodes: (ids, covered) => calls.shown.push({ ids, covered }), glowNodes() {} },
    './ui_copilot_stream.js': { drawStream: (stream, events, ctx) => { calls.stream = ctx; }, givenLine: () => null },
    './ui_copilot_tasks.js': { drawTaskRail() {}, taskListRows: () => [] },
    './ui_copilot_lens.js': { drawPrivacyButton() {}, lensBar: () => null, makeLens: () => null, openPrivacyMenu() {} },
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
const root = () => (function find(node) { return node.id === 'anomalous-copilot' ? node : node.children.map(find).find(Boolean); })(body);
const where = () => (root().hidden ? 'closed' : root().parentElement === aiPanel ? 'page' : root().parentElement === panel ? 'canvas' : 'nowhere');
const names = () => root().querySelector('.anomalous-copilot-switch').children[0].textContent;
const grow = () => root().querySelector('.is-grow');

// AMB's window, as browser.js shows and closes it: opening tells the co-pilot, the AI page draws it (ui_ai_workbench.js).
const aiPanel = new Element('div');
aiPanel.style.display = 'none';
body.append(aiPanel);
let shown = false;
const browser = {
    aiPanel, modal: { classList: { contains: name => name === 'visible' && shown } },
    goTo(page) {
        aiPanel.style.display = page === 'ai' ? 'flex' : 'none';
        if (page === 'ai') copilot.showCopilotPage(aiPanel, [['plug', 'aiConnect', () => {}]]);
    },
    show({ page }) {
        windowHeard['anomalous-browser-open'].forEach(listener => listener());
        shown = true;
        browser.goTo(page);
    },
    close: () => { shown = false; },
};
copilot.watchCopilot(() => browser);

// The window closed: beside the canvas.
await copilot.openCopilot('a');
assert.deepEqual([where(), names()], ['canvas', 'A']);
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
// Bigger: AMB's window on the AI page, the same task in it; the docked one is not left behind.
grow().onclick();
assert.deepEqual([where(), names(), shown], ['page', 'A', true]);
assert.equal(root().querySelector('.is-close').hidden, true, 'the window has its own close');
// While the window is open, whatever opens a task stays in it, from another page too.
await copilot.openCopilot('b');
assert.deepEqual([where(), names()], ['page', 'B']);
browser.goTo('models');
await copilot.openCopilot(null);
assert.deepEqual([where(), names(), aiPanel.style.display], ['page', 'copilotNewTask', 'flex']);
// Beside the canvas: the window closes, the task stays.
await copilot.openCopilot('a');
grow().onclick();
assert.deepEqual([where(), names(), shown], ['canvas', 'A', false]);
assert.equal(root().querySelector('.is-close').hidden, false);
// Nodes asked to be seen from the page: the window hides them, so it closes first.
grow().onclick();
calls.stream.showNodes([7, 8]);
assert.deepEqual([where(), shown], ['canvas', false]);
assert.deepEqual(calls.shown.at(-1).ids, [7, 8]);
assert.ok(calls.shown.at(-1).covered > 0, 'the nodes are brought into the part the docked co-pilot leaves free');
// AMB's window opened on another page: the docked co-pilot is gone at once; the AI page has its task again.
browser.show({ page: 'models' });
assert.equal(where(), 'closed');
browser.goTo('ai');
assert.deepEqual([where(), names()], ['page', 'A']);
// Another server answers (the review sandbox): the page starts over, never blank.
copilot.forgetCopilot();
assert.deepEqual([where(), names()], ['page', 'copilotNewTask']);
browser.close();

console.log('copilot_places ok');
