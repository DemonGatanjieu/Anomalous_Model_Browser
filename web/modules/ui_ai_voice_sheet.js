/**
 * "Voice a script" (发剧本配音) on the AI workbench's start page (ui_ai_starter_sheet.js renderStarterComposer,
 * card `voice`): first whether this computer can voice it (Anomalous_TTS and a usable character voice, read
 * with audio_engines.js loadVoices; without them a gentle line and the way to the Voices page, and Start says
 * so instead of starting), then the script (pasted, or a .txt / .md chosen or dropped, read as text only) with
 * the speakers found in it, then what the user would like (the voices to use, one file per line or per turn,
 * anything else). Start hands the AI the steps and the script (ai_voice_script.js) as the task's first messages;
 * the AI voices it with list_voices and speak, and the audio plays in the conversation (ui_ai_audio_results.js).
 */

import { docKind, MAX_TEXT_BYTES } from './ai_start_docs.js';
import { MAX_SCRIPT_CHARS, scriptMessages, speakersOf, usableVoices, voiceNote, voiceReadiness } from './ai_voice_script.js';
import { invalidateEngineCache, loadVoices } from './audio_engines.js';
import { translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { filePicker } from './ui_ai_start_attach.js';

const SPLITS = ['line', 'turn'];
const TITLE_CHARS = 24;

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

function button(className, label, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

function section(title, ...nodes) {
    const box = el('section', 'anomalous-ai-composer-section');
    box.append(el('h3', 'anomalous-ai-composer-h', title), ...nodes);
    return box;
}

/** The task's name: the script's first line that says something, cut short. */
function taskTitle(text) {
    const first = String(text).split('\n').map(line => line.trim()).find(Boolean) || '';
    return t('aiVoiceTask', { first: first.length > TITLE_CHARS ? `${first.slice(0, TITLE_CHARS)}…` : first });
}

/** The fields of the voice card: { nodes, task(), stop() } as renderStarterComposer takes them. */
export function voiceFields(owner) {
    let state = { readiness: 'loading', voices: [], error: '' };
    let alive = true;
    const chosen = new Set();
    let split = 'line';

    const status = el('div', 'anomalous-ai-voice-status');
    status.setAttribute('role', 'status');
    const chips = el('div', 'anomalous-ai-voice-chips');
    const toVoices = () => owner?.goTo?.('voices');
    const drawStatus = () => {
        const { readiness } = state;
        status.className = `anomalous-ai-voice-status is-${readiness}`;
        const words = readiness === 'ready' ? t('aiVoiceReady', { count: state.voices.length })
            : readiness === 'error' ? t('aiVoiceReadError', { error: state.error }) : t(`aiVoice_${readiness}`);
        status.replaceChildren(icon(readiness === 'ready' ? 'check' : readiness === 'loading' ? 'clock' : 'info', 15), el('span', 'anomalous-ai-voice-status-words', words));
        if (readiness === 'missing') status.append(button('anomalous-ai-voice-go', t('aiVoiceHowInstall'), toVoices));
        if (readiness === 'empty') status.append(button('anomalous-ai-voice-go', t('aiVoiceAddVoice'), toVoices));
        if (readiness === 'error') status.append(button('anomalous-ai-voice-go', t('aiVoiceRetry'), () => { invalidateEngineCache({ rescan: true }); read(); }));
        chips.replaceChildren(...state.voices.map((name) => {
            const chip = button('anomalous-ai-voice-chip', name, () => {
                if (chosen.has(name)) chosen.delete(name);
                else chosen.add(name);
                chip.setAttribute('aria-pressed', String(chosen.has(name)));
            });
            chip.setAttribute('aria-pressed', String(chosen.has(name)));
            return chip;
        }));
        voiceField.hidden = readiness !== 'ready';
    };
    const read = () => {
        state = { ...state, readiness: 'loading' };
        drawStatus();
        void loadVoices().then((result) => {
            if (!alive) return;
            state = { readiness: voiceReadiness(result), voices: usableVoices(result), error: result?.error || '' };
            drawStatus();
        });
    };

    const script = el('textarea', 'anomalous-ai-start-input anomalous-ai-voice-script');
    script.rows = 8;
    script.maxLength = MAX_SCRIPT_CHARS;
    script.placeholder = t('aiVoiceScriptHint');
    script.setAttribute('aria-label', t('aiVoiceStepScript'));
    const found = el('p', 'anomalous-ai-voice-found');
    const said = el('span', 'anomalous-ai-start-attach-hint', t('aiVoiceDropHint'));
    const drawFound = () => {
        const speakers = speakersOf(script.value);
        found.textContent = speakers.length ? t('aiVoiceFound', { names: speakers.join(t('listSeparator')) }) : script.value.trim() ? t('aiVoiceFoundNone') : '';
    };
    script.addEventListener('input', drawFound);
    const takeFile = async ([file]) => {
        said.classList.remove('is-error');
        if (!file) return;
        const fail = (key) => {
            said.textContent = t(key, { name: file.name });
            said.classList.add('is-error');
        };
        if (docKind(file) !== 'text') return fail('aiVoiceFileKind');
        if (!(file.size >= 0) || file.size > MAX_TEXT_BYTES) return fail('aiStartDocTooBig');
        const text = (await file.text()).replace(/\r\n?/g, '\n').trim();
        if (text.length > MAX_SCRIPT_CHARS) return fail('aiVoiceFileTooLong');
        script.value = text;
        said.textContent = t('aiVoiceFileTaken', { name: file.name });
        drawFound();
        script.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const picker = filePicker('.txt,.md,text/plain,text/markdown', files => void takeFile(files));
    const fileRow = el('div', 'anomalous-ai-voice-file');
    fileRow.append(button('anomalous-ai-start-attach-add', t('aiVoiceChooseFile'), picker.choose), said, picker.input);
    const scriptSec = section(t('aiVoiceStepScript'), script, fileRow, found);
    scriptSec.dataset.drop = t('aiStartDropHere');
    scriptSec.addEventListener('dragover', (event) => {
        if (![...(event.dataTransfer?.types || [])].includes('Files')) return;
        event.preventDefault();
        scriptSec.classList.add('is-dropping');
    });
    scriptSec.addEventListener('dragleave', () => scriptSec.classList.remove('is-dropping'));
    scriptSec.addEventListener('drop', (event) => {
        const files = [...(event.dataTransfer?.files || [])];
        if (!files.length) return;
        event.preventDefault(); // a file dropped on the page would otherwise open in the tab
        scriptSec.classList.remove('is-dropping');
        void takeFile(files);
    });

    const splitRow = el('div', 'anomalous-ai-voice-split');
    splitRow.setAttribute('role', 'radiogroup');
    splitRow.setAttribute('aria-label', t('aiVoiceSplit'));
    const splitButtons = SPLITS.map((kind) => {
        const choice = button('anomalous-ai-voice-split-choice', t(`aiVoiceSplit_${kind}`), () => {
            split = kind;
            splitButtons.forEach((item, at) => item.setAttribute('aria-checked', String(SPLITS[at] === split)));
        });
        choice.setAttribute('role', 'radio');
        choice.setAttribute('aria-checked', String(kind === split));
        return choice;
    });
    splitRow.append(...splitButtons);
    const words = el('input', 'anomalous-ai-start-input');
    words.type = 'text';
    words.maxLength = 300;
    words.placeholder = t('aiVoiceWordsHint');
    words.setAttribute('aria-label', t('aiVoiceWords'));
    const voiceField = el('div', 'anomalous-ai-voice-field');
    voiceField.append(el('span', 'anomalous-ai-start-label', t('aiVoicePick')), chips);
    const label = (text, control) => {
        const box = el('div', 'anomalous-ai-voice-field');
        box.append(el('span', 'anomalous-ai-start-label', text), control);
        return box;
    };
    const wishSec = section(t('aiVoiceStepWish'), voiceField, label(t('aiVoiceSplit'), splitRow), label(t('aiVoiceWords'), words));

    read();
    return {
        nodes: [status, scriptSec, wishSec],
        stop: () => { alive = false; },
        task: () => {
            if (state.readiness === 'loading') return 'aiVoiceNeedCheck';
            if (state.readiness !== 'ready') return state.readiness === 'error' ? 'aiVoiceNeedRead' : `aiVoiceNeed_${state.readiness}`;
            const text = script.value.trim();
            if (!text) return 'aiVoiceNeedScript';
            const messages = scriptMessages(text, t);
            return {
                title: taskTitle(text),
                note: voiceNote({ parts: messages.length, speakers: speakersOf(text), voices: [...chosen], split, words: words.value.trim() }, t),
                switches: {},
                brought: { notes: messages },
            };
        },
    };
}

/** From the co-pilot's start: the voice card on the AI page, Anomalous's window opened for it. */
export async function openVoiceStart(owner) {
    if (!owner) return;
    owner.show?.({ page: 'ai' });
    // Loaded when used: the workbench imports the co-pilot's parts (tests/load_order.mjs).
    (await import('./ui_ai_workbench.js')).openAiStarter(owner, 'voice');
}
