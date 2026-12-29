/**
 * A card of the Characters page and the user's AI: 「✦ 交给 AI」 shows what goes along (cast_brief.js) before it does; 「✦ AI 看图提炼」
 * hands over the picture and asks what is in it, line by line. When that answer is in the task, or pasted here, the card
 * offers to fill it in: a press puts it on the card, another takes it back. Nothing on a card changes without one.
 */

import { api } from '../../../scripts/api.js';
import { fillAnswer, readAnswer } from './cast_brief.js';
import { json } from './http_json.js';
import { translate as t } from './locales.js';
import { copyToClipboard } from './model_location.js';
import { aiWindow } from './ui_ai_connect.js';
import { uploadPicture } from './ui_ai_drop.js';
import { pictureItem } from './ui_ai_gallery_pick.js';
import { handCastToAi } from './ui_ai_handoff.js';
import { growing, writtenIn } from './ui_cast_tiles.js';
import { keptPictureUrl, outputPictureOf } from './ui_combo_cover.js';
import { anomalousAlert } from './ui_dialog.js';
import { button, el } from './ui_dom.js';
import { outputThumbnail } from './ui_kept_toast.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const TASKS = '/anomalous/ai_tasks';
const ASKED = 'anomalous_cast_asked'; // in this browser: the cards whose picture an AI was asked to look at, { file: when }
const ASKED_KEPT = 8, TASKS_READ = 3, LINE_CHARS = 90, WISH_CHARS = 300;

function asked() {
    try { return JSON.parse(localStorage.getItem(ASKED)) || {}; } catch { return {}; }
}
function remember(files) {
    const newest = Object.entries(files).sort((one, two) => two[1] - one[1]).slice(0, ASKED_KEPT);
    try { localStorage.setItem(ASKED, JSON.stringify(Object.fromEntries(newest))); } catch { /* the answer can still be pasted */ }
}

const text = (className, words) => el('p', className, words);

/** Shows what an AI gets of card `note`, with a line for the user's own words, and hands it over. `brief(extra)`: the card in words. */
export function castToAi(note, brief) {
    const { name } = note;
    const wish = writtenIn(el('input', 'amb-cast-ai-wish'));
    Object.assign(wish, { type: 'text', placeholder: t('castAiExtra'), maxLength: WISH_CHARS });
    wish.setAttribute('aria-label', wish.placeholder);
    const said = el('div', 'amb-cast-ai-text'), extra = () => wish.value.trim();
    wish.oninput = () => { said.textContent = brief(extra()); };
    wish.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.isComposing) go.click(); });
    wish.oninput();
    const body = el('div', 'amb-cast-ai');
    const go = button('anomalous-draw-go', t('castAiGo'), () => {
        close();
        void handCastToAi({ name, text: said.textContent, wish: extra() ? t('castAiWishWith', { name, extra: extra() }) : t('castAiWish', { name }) });
    });
    const foot = el('div', 'amb-cast-ai-foot');
    foot.append(button('anomalous-draw-small', t('castAiCopy'), () => void copyToClipboard(said.textContent, 'castAiCopied')), go);
    body.append(text('amb-cast-quiet', t('castAiLead')), wish, said, foot);
    const close = aiWindow(`✦ ${t('aiHand')}`, body);
    wish.focus();
}

/** The picture of card `data` as an AI gets one: the one in the gallery while it is there, else the card's own copy. Null: it has none. */
async function pictureForAi({ name, data }) {
    const image = outputPictureOf(data);
    if (image && (await fetch(outputThumbnail(image))).ok) return pictureItem({ type: 'image', folder: 'output', filename: image.filename, subfolder: image.subfolder || '' }, true);
    if (!data.cover_pic) return null;
    const copy = await fetch(keptPictureUrl(data.cover_pic));
    if (!copy.ok) return null;
    const blob = await copy.blob();
    return uploadPicture(new File([blob], `${name}.${blob.type.split('/')[1] || 'webp'}`, { type: blob.type }));
}

/** What `answer` would put on the card, a line each. */
function answerLines({ traits, outfits, poses, styles, bio }) {
    const named = items => items.map(({ name }) => name).join(t('listSeparator'));
    return [['castTrait', traits], ['castTab_outfits', named(outfits)], ['castTab_poses', named(poses)], ['castTab_style', named(styles)], ['castBio', bio]]
        .filter(([, said]) => said).map(([key, said]) => t('castAnswerLine', { label: t(key), text: said.length > LINE_CHARS ? `${said.slice(0, LINE_CHARS)}…` : said }));
}

/**
 * What an AI said of the picture of card `note`, offered on its page once it is there. `filled()`: the card has it, or has it no more; `signal` ends with
 * the page. { element, ask(): the window that hands the picture over and takes a pasted answer }.
 */
export function castAnswer(note, { filled, signal }) {
    const { data, name, filename } = note;
    const element = el('div', 'amb-cast-answer');
    element.hidden = true;
    let reading = false;

    function forget() {
        const files = asked();
        delete files[filename];
        remember(files);
        element.hidden = true;
    }
    function fill(answer) {
        const undo = fillAnswer(data, answer);
        forget();
        filled();
        showWorkbenchToast(t('castAnswerFilled'), { label: t('activityUndo'), run: () => { undo(); filled(); } });
    }
    function offer(answer) {
        const does = el('div', 'amb-cast-answer-ways');
        does.append(button('amb-cast-tool is-ai is-large', t('castAnswerFill'), () => fill(answer)), button('amb-cast-link', t('castAnswerNo'), forget));
        element.replaceChildren(el('strong', '', t('castAnswerThere')), ...answerLines(answer).map(line => text('', line)), does);
        element.hidden = false;
    }

    /** The newest answer with something for a card, in the tasks this one's request began. */
    async function look() {
        if (reading || !asked()[filename]) return;
        reading = true;
        try {
            const begins = t('castExtractWish', { name }).slice(0, 40);
            const { tasks } = await json(TASKS, { signal });
            for (const { id } of tasks.filter(({ title }) => title?.startsWith(begins)).slice(0, TASKS_READ)) {
                const task = await json(`${TASKS}/${encodeURIComponent(id)}`, { signal });
                const answer = (task.steps || []).filter(step => step.kind === 'note').map(step => readAnswer(step.text)).findLast(Boolean);
                if (answer) return void offer(answer);
            }
        } catch (error) {
            if (!signal.aborted) console.error('[AMB] Could not look for what the AI said:', error);
        } finally {
            reading = false;
        }
    }

    function ask() {
        const body = el('div', 'amb-cast-ai');
        const go = button('anomalous-draw-go', `✦ ${t('castExtractGo')}`, async () => {
            go.disabled = true;
            try {
                const picture = await pictureForAi(note);
                if (!picture) throw new Error(t('castExtractNoPicture'));
                remember({ ...asked(), [filename]: Date.now() });
                close();
                await handCastToAi({ name, wish: t('castExtractWish', { name }), text: t(`castAskForm_${data.about}`), pictures: [picture] });
            } catch (error) {
                go.disabled = false;
                void anomalousAlert(error.message);
            }
        });
        const found = el('div', 'amb-cast-ai-found');
        const pasted = growing('amb-cast-core-text', { value: '', label: t('castExtractPaste'), hint: t('castExtractPasteHint'), typed: (words) => {
            const answer = readAnswer(words);
            found.replaceChildren(...(answer ? [...answerLines(answer).map(line => text('', line)), button('amb-cast-tool is-ai is-large', t('castAnswerFill'), () => { close(); fill(answer); })]
                : words.trim() ? [text('amb-cast-quiet', t('castExtractPasteNone'))] : []));
        } });
        const foot = el('div', 'amb-cast-ai-foot');
        foot.append(go);
        body.append(text('amb-cast-quiet', t('castExtractLead')), foot, el('label', 'amb-cast-make-label', t('castExtractPaste')), pasted, found);
        const close = aiWindow(`✦ ${t('castExtract')}`, body);
        go.focus();
    }

    api.addEventListener('anomalous.ai_task', look, { signal });
    void look();
    return { element, ask };
}
