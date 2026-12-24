/**
 * The full form of the ways to start (ai_start_scenes.js) that ask for more than the co-pilot's box can hold, laid
 * out on the AI page: `say` (the words of the box, and what to build from: ui_ai_start_from.js), `private` (the prompt
 * sealed, LoRAs, one line the AI may read: ui_ai_private_sheet.js) and `voice` (a script to voice:
 * ui_ai_voice_sheet.js). It opens with what is written in the box so far (ai_start_draft.js), and "back" returns there.
 * Everything else is said in the box itself (ui_copilot_home.js).
 */

import { marked } from './ai_hide_mark.js';
import { clearStartDraft, startDraft } from './ai_start_draft.js';
import { composeFirstNote, startFactSentence } from './ai_start_from.js';
import { readStarters, readyLines, startOf } from './ai_start_scenes.js';
import { translate as t } from './locales.js';
import { startTask } from './ui_ai_handoff.js';
import { icon } from './ui_ai_icons.js';
import { loraPicker, sealFlow } from './ui_ai_private_sheet.js';
import { promptFetch } from './ui_ai_prompt_fetch.js';
import { applyTaskRoute, startFromSection } from './ui_ai_start_from.js';
import { voiceFields } from './ui_ai_voice_sheet.js';
import { drawBrought, readBrought } from './ui_copilot_home_attach.js';
import { button, el } from './ui_dom.js';
import { createViewScope } from './ui_lifecycle.js';

const MAX_SEALED = 1500;
const GISTS = ['aiStartGistEx1', 'aiStartGistEx2', 'aiStartGistEx3'];
const PROMISES = { say: ['start', 'kept', 'mind'], private: ['out'], voice: ['start', 'kept', 'mind'] }; // under "What happens on Start?"

function field(label, control) {
    const box = el('label', 'anomalous-ai-start-field');
    box.append(el('span', 'anomalous-ai-start-label', label), control);
    return box;
}

function section(title, ...nodes) {
    const box = el('section', 'anomalous-ai-composer-section');
    box.append(el('h3', 'anomalous-ai-composer-h', title), ...nodes);
    return box;
}

function examples(input, keys) {
    const row = el('div', 'anomalous-ai-start-examples');
    for (const key of keys) {
        row.append(button('anomalous-ai-start-example', t(key), () => {
            input.value = t(key);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.focus();
        }));
    }
    return row;
}

function privateFields(data) {
    const from = startFromSection({ data });
    const loras = loraPicker();
    const gist = el('input', 'anomalous-ai-start-input');
    gist.type = 'text';
    gist.placeholder = t('aiStartGistHint');
    gist.maxLength = 300;
    const prompt = el('textarea', 'anomalous-ai-start-input');
    prompt.placeholder = t('aiStartSealedHint');
    prompt.maxLength = MAX_SEALED;
    prompt.rows = 4;
    prompt.value = startDraft.text; // the sealed field: the words never reach the AI as they are
    const promptField = field(t('aiStartSealed'), prompt);
    promptField.classList.add('is-sealed');
    promptField.querySelector('.anomalous-ai-start-label').prepend(icon('lock', 13));
    promptField.querySelector('.anomalous-ai-start-label').append(promptFetch({ target: () => prompt }).button); // a saved prompt into it
    const gistField = field(t('aiStartGist'), gist);
    gistField.classList.add('is-plain');
    return {
        nodes: [section(t('aiStartStepWrite'), promptField, sealFlow()), section(t('aiStartStepFrom'), from.node),
            section(t('aiStartStepMore'), el('p', 'anomalous-ai-start-step-hint', t('aiStartStepMoreHint')), loras.node, gistField, examples(gist, GISTS))],
        stop: () => from.stop(),
        task: () => {
            const picked = from.read();
            if (picked.errorKey || picked.errorText) return picked;
            const sealed = prompt.value.trim();
            if (!gist.value.trim() && !sealed) return { errorKey: 'aiStartNeedGist' };
            from.save();
            const files = loras.read();
            const extra = [sealed ? t('aiPresetSayPrompt', { prompt: marked(sealed) }) : '',
                files.length ? t('aiStartUseLoras', { loras: files.join(t('listSeparator')) }) : ''].filter(Boolean).join(' ');
            return {
                title: gist.value.trim() || t('aiStartPrivateTask'),
                switches: { canvas: 'new', privacy: true },
                note: composeFirstNote(startFactSentence({ ...picked, secret: true }, t, marked), extra),
                beforeNote: picked.mode === 'new' ? id => applyTaskRoute(id, picked) : null,
            };
        },
    };
}

function sayFields(data) {
    const from = startFromSection({ data });
    const words = el('textarea', 'anomalous-ai-start-input');
    words.rows = 3;
    words.maxLength = 1000;
    words.placeholder = t('aiStartSayHint');
    words.setAttribute('aria-label', t('aiStartStepWrite'));
    words.value = startDraft.text;
    words.addEventListener('input', () => { startDraft.text = words.value; }); // the same words, back in the box too
    const tray = el('div', 'anomalous-copilot-home-tray');
    drawBrought(tray, startDraft, () => {});
    return {
        nodes: [section(t('aiStartStepWrite'), words, tray), section(t('aiStartStepFrom'), from.node)],
        stop: () => from.stop(),
        task: () => {
            const picked = from.read();
            if (picked.errorKey || picked.errorText) return picked;
            if (!words.value.trim()) return { errorKey: 'aiStartNeedText' };
            from.save();
            const { things, refs, notes } = readBrought(startDraft);
            const about = things.map(thing => thing.about).filter(Boolean);
            if (picked.mode === 'card' && picked.cardName) about.push({ type: 'workflow', name: picked.cardName });
            return {
                title: words.value.trim(), about, refs, notes,
                switches: { canvas: 'new' },
                note: composeFirstNote(startFactSentence({ ...picked, secret: false }, t), ''),
                beforeNote: picked.mode === 'new' ? id => applyTaskRoute(id, picked) : null,
            };
        },
    };
}

const FIELDS = { say: sayFields, private: privateFields, voice: (_data, owner) => voiceFields(owner) };

function promises(id) {
    const lines = el('details', 'anomalous-ai-start-lines');
    lines.append(el('summary', '', t('aiStartSheetMore')));
    for (const kind of PROMISES[id]) {
        const line = el('div', `anomalous-ai-start-line is-${kind}`);
        line.append(el('span', 'anomalous-ai-start-line-label', t(`aiStartSheet_${kind}`)), el('span', '', t(`aiStart_${id}_${kind}`)));
        lines.append(line);
    }
    return lines;
}

/** Draws the form of `id` in `host`. `back()`: to the co-pilot's box; `done()`: its task was made. Returns the way to put it away. */
export function renderStartForm(host, { owner, id, back, done }) {
    const scope = createViewScope();
    const start = startOf(id);
    const ready = el('div', 'anomalous-ai-composer-ready');
    const words = el('div', 'anomalous-ai-composer-title-words');
    words.append(el('h2', 'anomalous-ai-composer-title', start.name), el('p', 'anomalous-ai-composer-sub', t(`aiStart_${id}_body`)), ready);
    const head = el('div', 'anomalous-ai-composer-head');
    head.append(icon(start.icon, 30, 'anomalous-ai-start-sheet-icon'), words);

    const fields = el('div', 'anomalous-ai-composer-fields');
    const scroll = el('div', 'anomalous-ai-composer-scroll');
    scroll.append(head, fields, promises(id));

    const error = el('div', 'anomalous-ai-start-error');
    const clear = () => { error.textContent = ''; };
    let drawn = null;
    const go = button('anomalous-ai-start-go', t('aiStartGo'), async () => {
        const task = drawn?.task();
        if (!task || go.disabled) return;
        if (task.errorKey || task.errorText) {
            error.textContent = task.errorText || t(task.errorKey);
            return;
        }
        go.disabled = true;
        try {
            if (await startTask(owner, task, done)) clearStartDraft(); // on an error what is filled in stays
        } finally {
            go.disabled = false;
        }
    });
    const actions = el('div', 'anomalous-ai-start-actions');
    actions.append(go);
    const dock = el('div', 'anomalous-ai-composer-dock');
    dock.append(error, actions);
    const bar = el('div', 'anomalous-ai-composer-bar');
    const home = button('anomalous-copilot-back', undefined, back);
    home.append(icon('chevronLeft', 15), el('span', '', t('aiStartFormBack')));
    bar.append(home);

    const form = el('div', 'anomalous-ai-composer');
    form.append(bar, scroll, dock);
    form.addEventListener('input', clear);
    form.addEventListener('change', clear);
    form.addEventListener('click', (event) => { if (event.target.closest('button') !== go) clear(); });
    host.replaceChildren(form);

    void readStarters().then((data) => {
        if (scope.signal.aborted) return;
        const known = data || { workflows: [], models: 0 };
        ready.replaceChildren(...readyLines(id, known).map(({ ok, text }) => {
            const line = el('div', `anomalous-ai-start-ready-line${ok ? ' is-ok' : ''}`);
            line.append(icon(ok ? 'check' : 'alert', 13), el('span', '', text));
            return line;
        }));
        drawn = FIELDS[id](known, owner);
        if (drawn.stop) scope.onDispose(drawn.stop);
        fields.replaceChildren(...drawn.nodes);
        fields.querySelector('textarea, input:not([hidden]), button:not(:disabled):not([hidden])')?.focus();
    });
    return () => scope.dispose();
}
