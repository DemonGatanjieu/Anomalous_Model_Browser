// A small stand-in for the browser page, enough for the plugin's real modules to draw dialogs and cards
// and for a test to click, press keys and count requests. ComfyUI's own scripts resolve to a stand-in
// (the load-order test's hook). Call installPage() before importing any module under test.
import { register } from 'node:module';

register('../load_order/hooks.mjs', import.meta.url);

class Text {
    constructor(text) { this.ownText = String(text); this.parentNode = null; this.children = []; }
    get textContent() { return this.ownText; }
    remove() { El.prototype.remove.call(this); }
}

function matchesOne(node, part) {
    for (const piece of part.match(/[#.]?[\w-]+|\[[^\]]+\]/g) || []) {
        if (piece.startsWith('.')) { if (!node.names.has(piece.slice(1))) return false; }
        else if (piece.startsWith('#')) { if (node.id !== piece.slice(1)) return false; }
        else if (piece.startsWith('[')) {
            const [, name, value] = piece.match(/^\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]$/) || [];
            const have = node.getAttribute(name);
            if (have === null || (value !== undefined && have !== value)) return false;
        } else if (node.tagName !== piece.toUpperCase()) return false;
    }
    return true;
}

class El {
    constructor(tag) {
        this.tagName = tag.toUpperCase();
        this.children = [];
        this.parentNode = null;
        this.listeners = {};
        this.attributes = {};
        this.dataset = {};
        this.style = { setProperty() {}, removeProperty() {} };
        this.names = new Set();
        this.ownText = '';
        this.id = '';
        this.value = '';
        this.hidden = false;
        this.disabled = false;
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
    set textContent(value) { this.children = []; this.ownText = String(value ?? ''); }
    get textContent() { return this.ownText + this.children.map(child => child.textContent).join(''); }
    get firstChild() { return this.children[0] || null; }
    get lastChild() { return this.children.at(-1) || null; }
    get isConnected() {
        let node = this;
        while (node.parentNode) node = node.parentNode;
        return node === page.document.body;
    }
    append(...nodes) {
        for (const item of nodes) {
            if (item === null || item === undefined || item === false) continue;
            const node = typeof item === 'object' ? item : new Text(item);
            node.remove();
            node.parentNode = this;
            this.children.push(node);
        }
    }
    appendChild(node) { this.append(node); return node; }
    prepend(...nodes) { const rest = this.children.splice(0); this.append(...nodes); rest.forEach(node => this.append(node)); }
    replaceChildren(...nodes) {
        this.children.forEach(child => { child.parentNode = null; });
        this.children = [];
        this.append(...nodes);
    }
    insertSibling(nodes, offset) {
        const parent = this.parentNode;
        if (!parent) return;
        for (const item of nodes) {
            const node = typeof item === 'object' ? item : new Text(item);
            node.remove();
            node.parentNode = parent;
            parent.children.splice(parent.children.indexOf(this) + offset, 0, node);
        }
    }
    before(...nodes) { this.insertSibling(nodes, 0); }
    after(...nodes) { this.insertSibling(nodes.reverse(), 1); }
    replaceWith(...nodes) { this.before(...nodes); this.remove(); }
    remove() {
        if (!this.parentNode) return;
        if (this.contains?.(page.document.activeElement)) page.document.activeElement = page.document.body;
        this.parentNode.children = this.parentNode.children.filter(child => child !== this);
        this.parentNode = null;
    }
    contains(node) {
        for (let at = node; at; at = at.parentNode) if (at === this) return true;
        return false;
    }
    setAttribute(name, value) { this.attributes[name] = String(value); if (name === 'id') this.id = String(value); }
    getAttribute(name) { return name === 'id' && this.id ? this.id : this.attributes[name] ?? null; }
    removeAttribute(name) { delete this.attributes[name]; }
    hasAttribute(name) { return name in this.attributes; }
    toggleAttribute(name, force) { if (force ?? !(name in this.attributes)) this.attributes[name] = ''; else delete this.attributes[name]; }
    addEventListener(type, listener, options) { listen(this, type, listener, options); }
    dispatchEvent(event) { fire(this, event.type, { bubbles: event.bubbles }); return true; }
    removeEventListener(type, listener, options) { unlisten(this, type, listener, options); }
    click() {
        if (this.disabled && this.tagName === 'BUTTON') return;
        fire(this, 'click');
    }
    focus() { page.document.activeElement = this; }
    blur() { if (page.document.activeElement === this) page.document.activeElement = page.document.body; }
    select() {}
    scrollIntoView() {}
    getClientRects() { return this.isConnected && !this.hidden ? [{}] : []; }
    getBoundingClientRect() { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
    matches(selector) {
        return selector.split(',').map(part => part.trim().split(/\s+/)).some((chain) => {
            if (!matchesOne(this, chain.at(-1))) return false;
            let at = this.parentNode;
            for (let i = chain.length - 2; i >= 0; i--) {
                while (at && !(at instanceof El && matchesOne(at, chain[i]))) at = at.parentNode;
                if (!at) return false;
                at = at.parentNode;
            }
            return true;
        });
    }
    closest(selector) {
        for (let at = this; at instanceof El; at = at.parentNode) if (at.matches(selector)) return at;
        return null;
    }
    querySelectorAll(selector) {
        const found = [];
        const walk = node => node.children.forEach((child) => {
            if (!(child instanceof El)) return;
            if (child.matches(selector)) found.push(child);
            walk(child);
        });
        walk(this);
        return found;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

/** Where a listener goes: capture listeners (capture: true) run before the bubbling ones. */
const bucket = options => (options === true || options?.capture ? 'captures' : 'listeners');
function listen(owner, type, listener, options) { ((owner[bucket(options)] ||= {})[type] ||= []).push(listener); }
function unlisten(owner, type, listener, options) {
    const lists = owner[bucket(options)];
    if (lists?.[type]) lists[type] = lists[type].filter(item => item !== listener);
}

/** Sends `type` from `target` as the browser does: capture listeners from the window down, then
 * on<type> and listeners back up to the window. */
export function fire(target, type, init = {}) {
    let stopped = false;
    const event = {
        type, target, key: '', ctrlKey: false, metaKey: false, shiftKey: false, defaultPrevented: false, ...init,
        stopPropagation() { stopped = true; },
        stopImmediatePropagation() { stopped = true; },
        preventDefault() { this.defaultPrevented = true; },
    };
    const path = [];
    for (let at = target; at; at = at.parentNode) path.push(at);
    if (path.at(-1) === page.document.body) path.push(page.document, globalThis);
    for (const node of [...path].reverse()) {
        event.currentTarget = node;
        for (const listener of [...(node.captures?.[type] || [])]) listener.call(node, event);
        if (stopped) return event;
    }
    for (const node of path) {
        event.currentTarget = node;
        node[`on${type}`]?.call(node, event);
        for (const listener of [...(node.listeners?.[type] || [])]) listener.call(node, event);
        if (stopped) break;
    }
    return event;
}

const page = {};

/** Every native alert/confirm/prompt call, as "name: message" (each also throws; a try/catch in the page
 * could swallow that, so tests check this list is still empty). */
export const nativeCalls = [];

/** Puts the stand-in page on globalThis; `fetch(url, init)` answers requests (with { ok, status, json }). */
export function installPage({ fetch, lang = 'zh' } = {}) {
    const body = new El('body');
    const documentElement = new El('html');
    const listeners = {};
    const ownTags = new Map(); // custom elements: made, never told they are on the page
    const document = {
        body, documentElement, activeElement: body, listeners,
        createElement: tag => new (ownTags.get(tag) || El)(tag),
        createTextNode: text => new Text(text),
        createDocumentFragment: () => new El('fragment'),
        addEventListener(type, listener, options) { listen(this, type, listener, options); },
        removeEventListener(type, listener, options) { unlisten(this, type, listener, options); },
        querySelectorAll: selector => body.querySelectorAll(selector),
        querySelector: selector => body.querySelector(selector),
        getElementById: id => body.querySelector(`#${id}`),
    };
    page.document = document;
    const store = new Map([['anomalous_lang', lang]]);
    Object.assign(globalThis, {
        window: globalThis, document, fetch,
        HTMLElement: El,
        customElements: { get: tag => ownTags.get(tag), define: (tag, made) => ownTags.set(tag, made) },
        listeners: {},
        localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: key => store.delete(key) },
        requestAnimationFrame: callback => setTimeout(callback, 0),
        cancelAnimationFrame: id => clearTimeout(id),
        getComputedStyle: () => ({ getPropertyValue: () => '' }),
        matchMedia: () => ({ matches: false, addEventListener() {} }),
        innerWidth: 1440,
        innerHeight: 900,
        addEventListener: (type, listener, options) => listen(globalThis, type, listener, options),
        removeEventListener: (type, listener, options) => unlisten(globalThis, type, listener, options),
        dispatchEvent: () => true,
        ...Object.fromEntries(['MutationObserver', 'ResizeObserver', 'IntersectionObserver'].map(name => [name, class {
            observe() {}
            unobserve() {}
            disconnect() {}
        }])),
        __loadOrderStand: new Proxy({}, { get: (_, key) => (key === 'then' ? undefined : () => undefined) }),
    });
    Object.defineProperty(globalThis, 'navigator', { value: { language: lang, clipboard: {} }, configurable: true });
    URL.createObjectURL = () => 'blob:fixture';
    URL.revokeObjectURL = () => {};
    for (const name of ['alert', 'confirm', 'prompt']) {
        globalThis[name] = (message) => {
            nativeCalls.push(name + ": " + message);
            throw new Error(`native ${name}() called: a browser that blocks dialogs would break this button`);
        };
    }
    return document;
}

/** Lets pending promises and zero-delay timers run. */
export const settle = () => new Promise(resolve => setTimeout(resolve, 5));

/** The topmost AMB dialog (anomalousConfirm and its kin), or null. */
export const topDialog = () => page.document.querySelectorAll('.anomalous-dialog-overlay').at(-1) || null;

/** The button in `root` whose text is `label`. */
export function buttonNamed(root, label) {
    const found = root.querySelectorAll('button').find(node => node.textContent.trim() === label);
    if (!found) throw new Error(`no button "${label}" in: ${root.querySelectorAll('button').map(node => node.textContent.trim()).join(' | ')}`);
    return found;
}

/** A fetch stand-in that answers with `answer(url, init)` (an object becomes a 200 JSON reply) and keeps every request. */
export function recordingFetch(answer) {
    const calls = [];
    const fetch = async (url, init = {}) => {
        const call = { url: String(url), method: (init.method || 'GET').toUpperCase(), body: init.body };
        calls.push(call);
        const reply = await answer(call);
        if (reply && typeof reply.json === 'function') return reply;
        return { ok: true, status: 200, json: async () => reply ?? {} };
    };
    return { fetch, calls, writes: path => calls.filter(call => call.method !== 'GET' && call.url.startsWith(path)) };
}
