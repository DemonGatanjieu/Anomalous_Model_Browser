/** A pack's texts for a person: Markdown by others as page elements (web/modules/markdown_view.js). */
import assert from 'node:assert/strict';

class Node {
    constructor(tag) { this.tag = tag; this.children = []; }
    append(...nodes) { this.children.push(...nodes); }
    set textContent(value) { this.children = [value]; }
    get textContent() { return this.children.map(child => (typeof child === 'string' ? child : child.textContent)).join(''); }
    set innerHTML(_) { throw Error('a text by others never goes in as HTML'); }
}
globalThis.document = { createElement: tag => new Node(tag) };
const { markdownBlocks, markdownSpans, markdownView } = await import('../web/modules/markdown_view.js');

const kinds = text => markdownBlocks(text).map(block => block.type);
assert.deepEqual(kinds('# a\ntext\n---\n- one\n- two\n\n> said\n\n```js\ncode\n```\n| a | b |\n|---|---|\n| 1 | 2 |\nafter'),
    ['heading', 'text', 'rule', 'list', 'quote', 'code', 'table', 'text']);
assert.equal(markdownBlocks('一行\n接着\nand more\nwords')[0].text, '一行接着 and more words', 'a broken line is one paragraph');
const [table] = markdownBlocks('| a | b |\n|:--|--:|\n| `x|y` | p \\| q |');
assert.deepEqual([table.head, table.rows], [['a', 'b'], [['`x|y`', 'p | q']]]);
const [list, after] = markdownBlocks('3. one\n   more\n   - in\n\n4. two\n- other');
assert.deepEqual([list.ordered, list.start, list.items.length, list.items[0].map(block => block.type), after.ordered], [true, 3, 2, ['text', 'list'], false]);
assert.deepEqual(kinds('```\nnever closed'), ['code']);
assert.equal(markdownBlocks('- '.repeat(40) + 'deep').length, 1, 'depth has an end');
assert.ok(markdownBlocks('> '.repeat(3000) + 'x').length);

const spans = markdownSpans('a **b `c`** `` d`e `` [f](https://g.example/h) [i](javascript:alert(1)) **open');
assert.deepEqual(spans.map(span => span.type), ['text', 'bold', 'text', 'code', 'text', 'link', 'text']);
assert.equal(spans[3].text, 'd`e');
assert.equal(spans.at(-1).text, ' [i](javascript:alert(1)) **open', 'no link but to the web');
const began = performance.now();
for (const text of ['**'.repeat(50000), '`'.repeat(50000), '['.repeat(50000), `${'- '.repeat(3000)}\n`.repeat(20), '|'.repeat(50000)]) markdownView(text);
assert.ok(performance.now() - began < 2000, 'a strange file does not hold up the page');

const shown = markdownView('G46 and `x`\n\n<img src=x onerror=alert(1)>', {
    code: text => Object.assign(new Node('kbd'), { textContent: text }), words: text => (text.includes('G46') ? ['<', text] : null) });
assert.deepEqual(shown.children.map(node => node.tag), ['p', 'p']);
assert.deepEqual([shown.children[0].children[0], shown.children[0].children[2].tag], ['<', 'kbd'], 'what a word stands for is the caller\'s');
assert.equal(shown.children[1].textContent, '<img src=x onerror=alert(1)>', 'HTML stays letters');
console.log('pack reader: Markdown');
