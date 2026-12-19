// Null-safe DOM helpers in web/modules/ui_dom.js: el(), button(), and existing exports.
import assert from 'node:assert/strict';

function makeElement(tag) {
    const attrs = new Map();
    const children = [];
    const node = {
        tagName: String(tag).toUpperCase(),
        type: '',
        className: '',
        textContent: undefined,
        onclick: null,
        onchange: null,
        dataset: {},
        children,
        appendChild(child) {
            children.push(child);
            return child;
        },
        append(...nodes) {
            children.push(...nodes);
        },
        getAttribute(name) {
            return attrs.has(name) ? attrs.get(name) : null;
        },
        setAttribute(name, value) {
            attrs.set(name, String(value));
        },
        hasAttribute(name) {
            return attrs.has(name);
        },
        removeAttribute(name) {
            attrs.delete(name);
        },
        getAttributeNames() {
            return [...attrs.keys()];
        },
        get attributes() {
            return [...attrs.entries()].map(([name, value]) => ({ name, value }));
        },
        replaceWith(other) {
            node.replacedBy = other;
        },
        remove() {
            node.removed = true;
        },
    };
    return node;
}

globalThis.document = {
    activeElement: null,
    createElement: makeElement,
};

const { el, button, text, fitChips, jsonResponse, settle } = await import('../web/modules/ui_dom.js');

// el(): tag, className, null/undefined vs 0/""/string
const empty = el('div');
assert.equal(empty.tagName, 'DIV');
assert.equal(empty.className, '');
assert.equal(empty.textContent, undefined, 'omitted text must not touch textContent');

const withNull = el('span', 'amb-chip', null);
assert.equal(withNull.tagName, 'SPAN');
assert.equal(withNull.className, 'amb-chip');
assert.equal(withNull.textContent, undefined, 'null text must not write "null"');

const withUndefined = el('span', '', undefined);
assert.equal(withUndefined.className, '');
assert.equal(withUndefined.textContent, undefined, 'undefined text must not write "undefined"');

const withZero = el('span', 'amb-count', 0);
assert.equal(withZero.textContent, '0', '0 must be preserved as "0"');

const withEmptyStr = el('p', 'amb-empty', '');
assert.equal(withEmptyStr.textContent, '', 'empty string must be explicitly written');

const withText = el('div', 'amb-title', 'Hello');
assert.equal(withText.className, 'amb-title');
assert.equal(withText.textContent, 'Hello');

// button(): always type="button", null-safe label, optional onclick
let clicked = 0;
const handler = () => { clicked += 1; };
const btn = button('amb-btn', 'Save', handler);
assert.equal(btn.tagName, 'BUTTON');
assert.equal(btn.type, 'button');
assert.equal(btn.className, 'amb-btn');
assert.equal(btn.textContent, 'Save');
assert.equal(btn.onclick, handler);
btn.onclick();
assert.equal(clicked, 1);

const btnNull = button('', null);
assert.equal(btnNull.tagName, 'BUTTON');
assert.equal(btnNull.type, 'button');
assert.equal(btnNull.className, '');
assert.equal(btnNull.textContent, undefined);
assert.equal(btnNull.onclick, null);

const btnZero = button('amb-btn-zero', 0, 'not-a-function');
assert.equal(btnZero.textContent, '0');
assert.equal(btnZero.onclick, null);

const btnEmpty = button('amb-btn-empty', '', undefined);
assert.equal(btnEmpty.textContent, '');
assert.equal(btnEmpty.onclick, null);

// Existing exports remain intact and behave as before
const parent = makeElement('div');
const child = text(parent, 'span', null, 'amb-text');
assert.equal(child.tagName, 'SPAN');
assert.equal(child.className, 'amb-text');
assert.equal(child.textContent, '');
assert.equal(parent.children[0], child);

const childZero = text(parent, 'span', 0);
assert.equal(childZero.textContent, '0');

assert.equal(typeof fitChips, 'function');

const okPayload = await jsonResponse({ ok: true, json: async () => ({ ok: true }) }, 'fallback');
assert.deepEqual(okPayload, { ok: true });
await assert.rejects(
    () => jsonResponse({ ok: false, json: async () => ({ message: 'boom' }) }, 'fallback'),
    /boom/,
);
await assert.rejects(
    () => jsonResponse({ ok: false, json: async () => { throw new Error('not json'); } }, 'fallback'),
    /fallback/,
);

const host = makeElement('div');
settle(host, [el('span', 'a', 'one')]);
assert.equal(host.children.length, 1);
assert.equal(host.children[0].textContent, 'one');
settle(host, [el('span', 'a', 'two')]);
assert.equal(host.children.length, 1);
assert.equal(host.children[0].textContent, 'two');

console.log('ui_dom helpers: el(), button(), and existing exports passed.');
