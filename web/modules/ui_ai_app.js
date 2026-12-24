/**
 * The line for the AI app and the ways it gets there: copied, or the app itself opened on a new conversation with
 * the line already written in it (「打开 Claude」, 「打开 Codex」). Only apps whose makers document such a link are here
 * (Claude: support.claude.com "Open Claude Desktop with a link"; Codex: learn.chatgpt.com "Commands"); their links fill
 * the box and never send, so the user presses Send there. The page is not told whether an app came up: the line is
 * always copied on the same press, and the words say what to do when nothing did. The app opened last is kept in this
 * browser, and from then on a task just made opens it by itself (openKept) until the user unticks that (autoLine).
 */

import { translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { rehearsalSurfaceScope } from './ui_dialog.js';
import { button, el } from './ui_dom.js';

const APPS = [
    { id: 'claude', name: 'Claude', link: 'claude://code/new?q=' }, // its Claude Code side: there it can add AMB by itself
    { id: 'codex', name: 'Codex', link: 'codex://new?prompt=' },
];
const KEY = 'anomalous_ai_app'; // {id: the app opened last, auto: a new task opens it}
const BLOCKED_MS = 1000; // the page's rules refuse a frame at once, or not at all

const handed = new Map(); // task id -> {copied, app}: what became of its line on this page
let frame = null; // the one the last link went through

/** AMB's address for AI apps; `set` 'core' or 'mine' offers a shorter tool list (api/mcp_tool_sets.py). */
export const mcpAddress = (set = 'all') => `${location.origin}/anomalous/mcp${set === 'all' ? '' : `?tools=${set}`}`;

/** The sentence that has an AI connect itself to AMB. */
export const connectSentence = (set = 'all') => t('aiConnectSentence', { url: mcpAddress(set) });

/** The line that has an AI take task `title`: short once an AI app has called AMB, else it connects itself first. */
export const handSentence = (title, connected) => (connected ? t('aiHandSentence', { task: title }) : `${connectSentence()}${t('aiConnectSentenceTask', { task: title })}`);

/** Copies `sentence` through `doc`'s window (the one with the focus). Resolves { ok, sentence }. */
export async function copySentence(sentence, doc = document) {
    try {
        await doc.defaultView.navigator.clipboard.writeText(sentence);
        return { ok: true, sentence };
    } catch {
        return { ok: false, sentence };
    }
}

function kept() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}

function keep(choice) {
    try { localStorage.setItem(KEY, JSON.stringify(choice)); } catch { /* a browser that keeps nothing: pressed again next time */ }
}

const nameOf = id => APPS.find(app => app.id === id)?.name || '';

/** What became of a task's line on this page: {copied, app: the name of the app opened with it}. */
export const handedOf = taskId => handed.get(taskId) || {};

/**
 * Opens app `id` with `sentence` in it, from the user's press. Through a hidden frame of ComfyUI's own page: a link
 * followed by the page itself asks "leave this page?" over an unsaved workflow and uses up the press, which the desktop
 * window still needs. ComfyUI started with --offline lets no frame lead elsewhere; a new tab does it then.
 */
function openApp(id, sentence) {
    if (rehearsalSurfaceScope()) return;
    const link = APPS.find(app => app.id === id).link + encodeURIComponent(sentence);
    const heard = () => document.removeEventListener('securitypolicyviolation', refused);
    const refused = (event) => {
        if (event.effectiveDirective !== 'frame-src') return; // another extension's
        heard();
        window.open(link, '_blank');
    };
    document.addEventListener('securitypolicyviolation', refused);
    setTimeout(heard, BLOCKED_MS);
    frame?.remove();
    frame = el('iframe');
    frame.hidden = true;
    frame.src = link;
    document.body.append(frame);
}

/** Task `taskId` was just made and its line went to the clipboard (`ok`) or not: the app opened last comes up with it, unless unticked. */
export function openKept(taskId, { ok, sentence }) {
    const { id, auto } = kept();
    const app = auto ? nameOf(id) : '';
    if (app) openApp(id, sentence);
    handed.set(taskId, { copied: ok, app });
}

/**
 * A button for each app. `take(doc)` copies the line and resolves { ok, sentence }; `opened(name)` runs once the app was
 * asked for (`taskId`: whose line, remembered as handed). The app opened last is the filled one; before the first, all are.
 * `rehearse(name)` (the review console) is told of a press instead.
 */
export function appButtons({ take, taskId = '', opened, rehearse = null }) {
    const row = el('div', 'anomalous-ai-app-row');
    const last = nameOf(kept().id);
    for (const { id, name } of APPS) {
        const open = button(`anomalous-ai-app-open${last && last !== name ? ' is-quiet' : ''}`, '', async () => {
            if (rehearse) return void rehearse(name);
            const { ok, sentence } = await take(row.ownerDocument);
            openApp(id, sentence);
            keep({ auto: true, ...kept(), id });
            if (taskId) handed.set(taskId, { copied: ok, app: name });
            opened(name);
        });
        open.append(icon('popout', 14), el('span', '', t('aiAppOpen', { app: name })));
        row.append(open);
    }
    return row;
}

/** Whether a new task opens the app by itself, as a tick; null before one was ever opened from here. */
export function autoLine() {
    const { id, auto } = kept();
    if (!nameOf(id)) return null;
    const line = el('label', 'anomalous-ai-app-auto');
    const tick = el('input');
    tick.type = 'checkbox';
    tick.checked = Boolean(auto);
    tick.onchange = () => keep({ ...kept(), auto: tick.checked });
    line.append(tick, el('span', '', t('aiAppAuto', { app: nameOf(id) })));
    return line;
}
