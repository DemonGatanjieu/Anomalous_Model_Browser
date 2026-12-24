/** A pack's texts for a person: the records found in a chapter (web/modules/pack_records.js) and Markdown as page elements (markdown_view.js). */
import assert from 'node:assert/strict';

class Node {
    constructor(tag) { this.tag = tag; this.children = []; }
    append(...nodes) { this.children.push(...nodes); }
    set textContent(value) { this.children = [value]; }
    get textContent() { return this.children.map(child => (typeof child === 'string' ? child : child.textContent)).join(''); }
    set innerHTML(_) { throw Error('a text by others never goes in as HTML'); }
}
globalThis.document = { createElement: tag => new Node(tag) };
const { byNumber, matching, recordsOf } = await import('../web/modules/pack_records.js');
const { markdownBlocks, markdownSpans, markdownView } = await import('../web/modules/markdown_view.js');

const CHAPTER = `# G rules
before

## Group one
### G10 Ten（12 号实测，2026-11-06）
ten

#### What came out
1.05

\`\`\`
## not a heading
\`\`\`

---

## G2 Two (first (inner) try 3)
two
### 结论
so
### G2 补：more
more
### A plain part
not a record
### 贴着边（实测）
no number
`;
const found = recordsOf('book', CHAPTER);
assert.deepEqual(found.map(({ number, name, when }) => [number, name, when]), [
    ['G10', 'Ten', '12 号实测，2026-11-06'], ['G2', 'Two', 'first (inner) try 3'], ['G2', '补：more', ''], ['', '贴着边', '实测']]);
assert.equal(found[0].heading, 'G10 Ten（12 号实测，2026-11-06）', 'the heading as it stands, for the AI to find');
assert.match(found[0].text, /^ten[\s\S]*#### What came out[\s\S]*## not a heading\n```$/, 'its own parts with it, no line under the last');
assert.match(found[1].text, /### 结论\nso$/);
assert.equal(new Set(found.map(item => item.id)).size, 4);
assert.deepEqual(byNumber([found[3], found[2], found[0], found[1]]).map(item => item.name), ['Two', '补：more', 'Ten', '贴着边']);
assert.deepEqual(matching(found, ' TEN 1.05', item => item.name + item.text).map(item => item.name), ['Ten'], 'every word, in any case');
assert.equal(matching(found, '  ', () => '').length, 4);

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
console.log('pack reader: records and Markdown');
