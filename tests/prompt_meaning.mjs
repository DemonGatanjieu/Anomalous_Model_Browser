// node tests/prompt_meaning.mjs — 中文意思 on a workflow's prompts (ui_prompt_meaning.js): what of a prompt is translated, which
// prompts have the button in which language, that only a press sends anything, and that what is kept shows by itself later.
import assert from 'node:assert/strict';

const kept = new Map();
globalThis.localStorage = { getItem: key => (kept.has(key) ? kept.get(key) : null), setItem: (key, value) => kept.set(key, String(value)) };
await import('./load_order/page.mjs');

class Node {
    constructor(tag) { Object.assign(this, { tag, children: [], attributes: {}, textContent: '', disabled: false, parent: null, classList: { add() {}, remove() {} } }); }
    append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
    appendChild(node) { this.append(node); return node; }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this); this.parent = null; }
    setAttribute(name, value) { this.attributes[name] = value; }
    get lastChild() { return this.children.at(-1); }
}
const stand = globalThis.document;
globalThis.document = new Proxy({}, { get: (_, key) => (key === 'createElement' ? tag => new Node(tag) : stand[key]) });
globalThis.anomalous_browser_lang = 'zh';
const { addPromptMeaning, meaningTarget, plainLines } = await import('../web/modules/ui_prompt_meaning.js');

// 1. What is translated: the words, a line a line; weights, LoRA tags, escapes and underscores aside.
assert.deepEqual(plainLines('masterpiece, ((soft light:1.2), rim_light:0.9), <lora:a b:0.8>, artist \\(name\\)\n\n  two cats,, asleep  '),
    ['masterpiece, soft light, rim light, artist (name)', '', 'two cats, asleep']);

// 2. Who needs it.
assert.deepEqual(['a cat on a roof', '一只猫坐在屋顶上', '一只猫，masterpiece', '猫が屋根の上で寝ている', '', '1024, 8'].map(meaningTarget), ['zh-CN', '', '', 'zh-CN', '', '']);
globalThis.anomalous_browser_lang = 'en';
assert.deepEqual(['a cat on a roof', '一只猫坐在屋顶上'].map(meaningTarget), ['', 'en']);
globalThis.anomalous_browser_lang = 'zh';

// 3. The button.
const sent = [];
let answer = body => ({ status: 200, json: { paragraphs: body.paragraphs.map(line => `「${line}」`), engine: 'google', kept: false } });
globalThis.fetch = async (url, { body }) => {
    sent.push({ url, ...JSON.parse(body) });
    const { status, json } = answer(sent.at(-1));
    return { ok: status === 200, status, json: async () => json };
};
const settle = async () => { for (let turn = 0; turn < 8; turn += 1) await null; };
const draw = (text) => {
    const [head, box] = [new Node('div'), new Node('div')];
    addPromptMeaning(head, box, text);
    return { press: head.children[0], meaning: () => box.children[0]?.children[0].textContent, again: () => box.children[0].children[1].onclick({}) };
};
assert.equal(draw('一只猫').press, undefined);
const first = draw('a (red:1.2) cat\nasleep');
assert.deepEqual([sent.length, first.press.textContent, first.meaning()], [0, '中文意思', undefined], 'nothing is sent before a press');
first.press.onclick({});
assert.deepEqual([first.press.disabled, first.press.textContent], [true, '正在翻译…']);
await settle();
assert.deepEqual([first.meaning(), first.press.attributes['aria-pressed'], first.press.disabled], ['「a red cat」\n「asleep」', 'true', false]);
assert.deepEqual(sent, [{ url: '/anomalous/translate_description', paragraphs: ['a red cat', 'asleep'], target: 'zh-CN', provider: 'auto', kept_only: false, fresh: false }]);

// drawn again it is there at once, also with another weight; another prompt is only looked for among the kept ones, once
assert.equal(draw('a (red:0.7) cat\nasleep').meaning(), '「a red cat」\n「asleep」');
assert.equal(sent.length, 1);
answer = () => ({ status: 200, json: { paragraphs: [], kept: false } });
const other = draw('a dog');
await settle();
assert.deepEqual([other.meaning(), sent.length, sent[1].kept_only], [undefined, 2, true]);
draw('a dog');
assert.equal(sent.length, 2);
answer = body => ({ status: 200, json: { paragraphs: body.paragraphs.map(() => '存过的'), engine: 'google', kept: true } });
const known = draw('a bird');
await settle();
assert.equal(known.meaning(), '存过的', 'a kept one shows by itself');

// folded it stays folded; translated once more in place of the kept one; a failure leaves everything as it was
first.press.onclick({});
assert.deepEqual([first.meaning(), draw('a red cat\nasleep').meaning(), kept.get('anomalous_prompt_meaning')], [undefined, undefined, '0']);
known.again();
await settle();
assert.deepEqual([sent.at(-1).fresh, known.meaning()], [true, '存过的']);
answer = () => ({ status: 502, json: { error: 'no', engine: 'google', code: 'busy' } });
const none = draw('a fish');
none.press.onclick({});
await settle();
assert.deepEqual([none.meaning(), none.press.textContent, none.press.disabled], [undefined, '中文意思', false]);
console.log('prompt_meaning: ok');
