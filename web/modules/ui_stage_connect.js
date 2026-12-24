/**
 * Anomalous Stage in the control library: a separate program (its own repository) in which an AI builds a shot from grey
 * figures and blocks and hands it over to POST /anomalous/drafts/import. AMB neither downloads nor starts it; this window,
 * from the drafts tab and the "Connect an AI" window, says what it is, gives the sentence with which the user's AI sets it
 * up for this ComfyUI's port, and has a line that turns green once a scene has come (asked only while the window shows).
 */
import { translate as t } from './locales_control.js';
import { listPoses } from './pose_library.js';
import { aiWindow, copyLine } from './ui_ai_connect.js';

const REPO = 'https://github.com/DemonGatanjieu/Anomalous_Stage';
const LOOK_MS = 3000;

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

/** This ComfyUI as a program beside it reaches it: the stage sends to its own computer only, whatever address the page has. */
const address = () => `http://127.0.0.1:${location.protocol === 'http:' && location.port || 8188}`;

/** Whether a 3D scene has come: `onKnown()` when one was there already, `onScene()` for one that comes while the line shows. */
function sceneLine(onKnown, onScene) {
    const line = el('div', 'anomalous-ai-connect-live');
    line.setAttribute('role', 'status');
    const words = el('span', '', t('stageWaiting'));
    line.append(el('span', 'anomalous-ai-visit-dot'), words);
    const say = (key, scene) => {
        line.classList.add('is-known');
        words.textContent = t(key, { name: scene.title.zh });
    };
    let before = null;
    const look = async () => {
        if (!line.isConnected) return;
        if (!document.hidden) try {
            const scenes = (await listPoses(undefined, 'draft')).items.filter(item => item.origin === '3d'); // newest first
            const fresh = before && scenes.find(item => !before.has(item.id));
            if (fresh) {
                say('stageCame', fresh);
                onScene?.();
            } else if (!before && scenes.length) {
                say('stageKnown', scenes[0]);
                onKnown();
            }
            before = new Set(scenes.map(item => item.id));
        } catch (_) { /* asked again in a moment */ }
        setTimeout(look, LOOK_MS);
    };
    setTimeout(look);
    return line;
}

/** `onScene()`: a scene came while the window was open. */
export function openStageConnect(onScene = null) {
    const box = el('div', 'anomalous-ai-connect anomalous-stage-connect');
    const shot = el('img', 'anomalous-stage-shot');
    Object.assign(shot, { alt: t('stageShot'), width: 1000, height: 226, decoding: 'async', src: new URL('../assets/stage_example.webp', import.meta.url).href });
    const setup = el('details', 'anomalous-ai-connect-apps');
    setup.open = true;
    const sentence = copyLine(t('stageSentence', { repo: REPO, url: address() }), { code: false, label: t('aiConnectCopySentence') });
    sentence.classList.add('is-rules');
    setup.append(el('summary', '', t('stageSetup')), sentence);
    const page = el('a', 'anomalous-stage-page', t('stagePage'));
    Object.assign(page, { href: REPO, target: '_blank', rel: 'noopener noreferrer' });
    box.append(shot, el('div', 'anomalous-stage-what', t('stageWhat')), setup, sceneLine(() => { setup.open = false; }, onScene),
        el('div', 'anomalous-ai-connect-step', t('stageSay')), copyLine(t('stageSayExample'), { code: false }),
        el('div', 'anomalous-ai-connect-note', t('stageNote')), page);
    aiWindow(t('stageTitle'), box);
}
