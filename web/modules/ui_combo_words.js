/**
 * The word packs of a combo's models (prompt_model_packs.js) on the models' cards: each pack one button that puts its
 * words in the combo's positive prompt, or takes them out again, and says whether they are in. The box frames the words
 * of a pack under its model's cover, as on the Prompts page.
 */

import { translate as t } from './locales.js';
import { packsOf, readModels } from './prompt_model_packs.js';
import { button, el } from './ui_dom.js';

const SHOWN = 4; // more packs stand behind "+N"

/**
 * `positive()` is the box the words go into (ui_prompt_box_editor.js, null without one), `onPacks(packs)` hears the packs
 * of all the models. Returns { line(path, main) (the packs' line for a model's card, empty when it has none), look()
 * (reads the models of the lines on the page, after they changed), mark() (says anew which are in) }.
 */
export function createComboWords({ scope, positive, onPacks }) {
    let lines = [];
    let buttons = []; // [{ node, pack }]

    function mark() {
        const found = positive()?.packs() || [];
        for (const { node, pack } of buttons) {
            const missing = found.find(item => item.id === pack.id)?.missing;
            const inside = Boolean(missing) && (pack.loose || !missing.length);
            node.setAttribute('aria-pressed', missing && !inside ? 'mixed' : String(inside));
            node.textContent = `${inside ? '✓' : '＋'} ${pack.label}`;
            node.title = `${missing?.length && !pack.loose ? t('promptPackFillHint', { words: missing.join(', ') }) : t(missing ? 'promptWordsOutHint' : 'promptWordsAddHint')}\n${pack.words.join(', ')}`;
        }
    }

    function draw(line, packs) {
        const items = packs.map((pack) => {
            const node = button('amb-combo-word', '', () => positive().togglePack(pack.id));
            buttons.push({ node, pack });
            return node;
        });
        line.replaceChildren(...items.slice(0, SHOWN));
        if (items.length <= SHOWN) return;
        const more = button('amb-combo-word', `+${items.length - SHOWN}`, () => more.replaceWith(...items.slice(SHOWN)));
        line.append(more);
    }

    return {
        line(path, main) {
            const node = el('div', 'amb-combo-words');
            lines = [...lines, { node, name: path, main }];
            return node;
        },
        async look() {
            await null; // the cards drawn just now are on the page then
            const asked = lines = lines.filter(({ node }) => node.isConnected);
            if (!positive()) return;
            try {
                const models = await readModels(asked.map(({ name, main }) => ({ name, main })), scope.signal);
                if (scope.signal.aborted || asked !== lines) return;
                buttons = [];
                asked.forEach(({ node }, index) => draw(node, packsOf(models[index])));
                onPacks(models.flatMap(packsOf));
                mark();
            } catch (error) {
                if (!scope.signal.aborted) console.warn('[AMB] Could not read the word packs of a combo:', error);
            }
        },
        mark,
    };
}
