/**
 * 中文意思 on the prompts of a workflow's page (阅读, 参数): what a prompt says in the language of the page, under it; the prompt
 * itself never changes. Asked for by a press, by the provider the Prompts page uses (translation_provider.js), and kept on
 * this computer (api/description_translation.py): the same words show at once the next time, offline too, until they are
 * folded away. Weights, LoRA tags and underscores are left out of what is translated, so another weight asks nothing anew.
 */

import { translate as t } from './locales.js';
import { pageGlossLang } from './prompt_gloss.js';
import { needsEnglish, translateKept } from './translation_service.js';
import { button, el } from './ui_dom.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { translationFailedText } from './ui_translation_source.js';

const SHOWN_KEY = 'anomalous_prompt_meaning'; // '1': the meanings kept already show by themselves
const MOST = 300;
const known = new Map();  // target and words -> the meaning, a text a line
const folded = new Map(); // what was opened or folded since the page was loaded
const asked = new Set();  // looked for among the kept ones

const remembered = () => { try { return localStorage.getItem(SHOWN_KEY) === '1'; } catch { return false; } };
const remember = (on) => { try { localStorage.setItem(SHOWN_KEY, on ? '1' : '0'); } catch { /* for this visit only */ } };

/** The words of a prompt, line by line, without what is not said: LoRA tags, weights, escapes, underscores. */
export function plainLines(text) {
    let words = String(text || '').replace(/<[^<>\n]*:[^<>\n]*>/g, ' ');
    for (let before = ''; before !== words;) {
        before = words;
        words = words.replace(/(?<!\\)\(([^()]*?):\s*-?\d*\.?\d+\s*\)/g, '$1');
    }
    return words.replace(/\\([()[\]])/g, '$1').replace(/(?<=\p{L}|\d)_(?=\p{L}|\d)/gu, ' ').split(/\r?\n/)
        .map(line => line.replace(/\s+/g, ' ').replace(/(?:\s*,)+/g, ',').replace(/^[\s,]+|[\s,]+$/g, ''));
}

/** The language a prompt's meaning is said in, or '' when the reader has it already: mostly Chinese on a Chinese page, English on any other. */
export function meaningTarget(text) {
    const words = plainLines(text).join(' ');
    if (pageGlossLang() !== 'zh-CN') return needsEnglish(words) ? 'en' : '';
    const chinese = (words.match(/\p{Script=Han}/gu) || []).length;
    const other = (words.match(/\p{Script=Latin}{2,}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}|\p{Script=Cyrillic}{2,}/gu) || []).length;
    return other * 2 > chinese ? 'zh-CN' : '';
}

function learn(key, lines) {
    if (known.size >= MOST) known.delete(known.keys().next().value);
    known.set(key, lines);
}

/** Puts the button into `head`, the line over the prompt `text`, and its meaning at the end of `box`; nothing for a prompt that needs none. */
export function addPromptMeaning(head, box, text) {
    const target = meaningTarget(text);
    if (!target) return;
    const lines = plainLines(text);
    const key = `${target}\n${lines.join('\n')}`;
    let part = null;
    const paint = () => {
        part?.remove();
        part = el('div', 'anomalous-pm-meaning');
        part.lang = target;
        part.append(el('p', '', known.get(key).join('\n')), button('anomalous-pm-again', '↻', () => void read(true), t('promptMeaningAgain')));
        part.lastChild.setAttribute('aria-label', t('promptMeaningAgain'));
        box.append(part);
        press.setAttribute('aria-pressed', 'true');
    };
    const read = async (fresh = false) => {
        if (press.disabled) return;
        press.disabled = true;
        press.textContent = t('promptMeaningBusy');
        const answer = known.has(key) && !fresh ? { ok: true, lines: known.get(key) } : await translateKept(lines, target, { fresh });
        press.disabled = false;
        press.textContent = t('promptMeaning');
        if (!answer.ok) return showWorkbenchToast(translationFailedText(answer));
        learn(key, answer.lines);
        folded.set(key, false);
        remember(true);
        paint();
    };
    const press = button('anomalous-pm-press', t('promptMeaning'), () => {
        if (!part) return void read();
        part.remove();
        part = null;
        press.setAttribute('aria-pressed', 'false');
        folded.set(key, true);
        remember(false);
    }, t('promptMeaningTip'));
    press.setAttribute('aria-pressed', 'false');
    head.append(press);
    if (folded.get(key) ?? !remembered()) return;
    if (known.has(key)) return paint();
    if (asked.has(key)) return;
    asked.add(key);
    void translateKept(lines, target, { keptOnly: true }).then((answer) => {
        if (!answer.ok) return;
        learn(key, answer.lines);
        if (!part && !folded.get(key)) paint();
    });
}
