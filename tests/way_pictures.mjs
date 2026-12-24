/** The small drawings of what each way does (web/modules/ui_way_pictures.js) against the ways themselves (api/blocks/). */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

class Node {
    constructor(tag) { this.tag = tag; this.children = []; this.className = ''; }
    append(...nodes) { this.children.push(...nodes); }
    setAttribute() {}
}
globalThis.document = { createElement: tag => new Node(tag) };
const { WAYS, wayPictures } = await import('../web/modules/ui_way_pictures.js');

const folder = new URL('../api/blocks/', import.meta.url);
const blocks = readdirSync(folder).filter(file => file.endsWith('.json')).map(file => file.slice(0, -5));
assert.deepEqual(Object.keys(WAYS).sort(), blocks.sort(), 'every way is drawn, and nothing that is no way');

for (const name of blocks) {
    const { guide } = JSON.parse(readFileSync(new URL(`${name}.json`, folder), 'utf8').replace(/^\uFEFF/, ''));
    for (const lang of ['zh', 'en']) {
        const steps = guide[lang].steps;
        const strip = wayPictures(name, steps, 'sketch').children[0];
        const drawn = strip.children.map(figure => figure.children[0]);
        assert.deepEqual(strip.children.map(figure => figure.children[1].textContent), steps, `${name} (${lang}): one drawing for each of its words`);
        assert.deepEqual(drawn.map(frame => frame.children.length), steps.map((_, at) => (at ? 1 : 0)), `${name}: a sign before each but the first`);
        for (const { innerHTML } of drawn) {
            assert.doesNotMatch(innerHTML, /undefined|NaN|\[object/, `${name}: a drawing has every colour and place it names`);
            const open = [];
            for (const [, close, tag, empty] of innerHTML.matchAll(/<(\/?)([a-z]+)[^>]*?(\/?)>/g)) {
                if (close) assert.equal(open.pop(), tag, `${name}: closed in order`);
                else if (!empty) open.push(tag);
            }
            assert.equal(open.length, 0, `${name}: nothing left open`);
        }
    }
}
assert.equal(wayPictures('no_such_way', ['a'], ''), null);
assert.equal(wayPictures('picture', undefined, ''), null, 'a way without words shows none');
console.log(`way pictures: ${blocks.length} ways`);
