/**
 * The line for the AI app and the ways it gets there: copied, or the app itself opened on a new conversation with
 * the line already written in it (「打开 Claude」). Only apps whose makers document such a link are here (Claude:
 * support.claude.com "Open Claude Desktop with a link"; Codex: learn.chatgpt.com "Commands"; Antigravity:
 * antigravity.google/docs/features; OpenCode: its app's own source, deep links); their links fill the box and never
 * send, so the user presses Send there. Of those, the ones on this computer get a button (api/ai_apps.py). The page is
 * not told whether an app came up: the line is always copied on the same press, and the words say what to do when
 * nothing did. The app opened last is kept in this browser, and from then on a task just made opens it by itself
 * (openKept) until the user unticks that (autoLine).
 */

import { translate as t } from './locales.js';
import { taskTitle } from './ai_task_title.js';
import { icon } from './ui_ai_icons.js';
import { rehearsalSurfaceScope } from './ui_dialog.js';
import { el, namedButton } from './ui_dom.js';

const APPS = [
    { id: 'claude', name: 'Claude', link: 'claude://code/new?q=' }, // its Claude Code side: there it can add AMB by itself
    { id: 'codex', name: 'Codex', link: 'codex://new?prompt=' },
    { id: 'antigravity', name: 'Antigravity', link: 'antigravity://open?prompt=' },
    { id: 'opencode', name: 'OpenCode', link: 'opencode://new-session?directory={folder}&prompt=', opened: 'aiAppFolderHint' }, // it asks about the folder first
];
const KEY = 'anomalous_ai_app'; // {id: the app opened last, auto: a new task opens it}
const BLOCKED_MS = 1000; // the page's rules refuse a frame at once, or not at all

const handed = new Map(); // task id -> {copied, app}: what became of its line on this page
let frame = null; // the one the last link went through
let asked = null; // the answer to which apps are here, asked for once a page
let here = null; // those of APPS, once it came

/** AMB's address for AI apps; `set` 'core' or 'mine' offers a shorter tool list (api/mcp_tool_sets.py). */
export const mcpAddress = (set = 'all') => `${location.origin}/anomalous/mcp${set === 'all' ? '' : `?tools=${set}`}`;

/** The sentence that has an AI connect itself to AMB. */
export const connectSentence = (set = 'all') => t('aiConnectSentence', { url: mcpAddress(set) });

/** The line that has an AI take `task`: short once an AI app has called AMB, else it connects itself first. One an AI was on before is named by its id, so any AI finds it. */
export function handSentence(task, connected) {
    const named = { task: taskTitle(task), id: task.id };
    if (!connected) return connectSentence() + t('aiConnectSentenceTask', named);
    return t(task.client ? 'aiGoOnSentence' : 'aiHandSentence', named);
}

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

/** Fills `here`: the apps on this computer, or every one where the server cannot say (OpenCode only with its folder). */
function findApps() {
    asked ??= fetch('/anomalous/ai_apps').then(answer => answer.json()).catch(() => ({})).then(({ apps, folder }) => {
        here = APPS.filter(app => (!apps || apps.includes(app.id)) && (folder || !app.link.includes('{folder}')))
            .map(app => ({ ...app, link: app.link.replace('{folder}', encodeURIComponent(folder)) }));
    });
    return asked;
}

/** What to do in the app named `name` once it was asked for. */
export const openedHint = name => t(APPS.find(app => app.name === name)?.opened || 'aiAppOpenedHint');

/** What became of a task's line on this page: {copied, app: the name of the app opened with it}. */
export const handedOf = taskId => handed.get(taskId) || {};

/**
 * Opens `app` with `sentence` in it, from the user's press. Through a hidden frame of ComfyUI's own page: a link
 * followed by the page itself asks "leave this page?" over an unsaved workflow and uses up the press, which the desktop
 * window still needs. ComfyUI started with --offline lets no frame lead elsewhere; a new tab does it then.
 */
function openApp(app, sentence) {
    if (rehearsalSurfaceScope()) return;
    const link = app.link + encodeURIComponent(sentence);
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
export async function openKept(taskId, { ok, sentence }) {
    const { id, auto } = kept();
    if (auto) await findApps();
    const app = auto && here.find(one => one.id === id);
    if (app) openApp(app, sentence);
    handed.set(taskId, { copied: ok, app: app?.name || '' });
}

/**
 * A button for each app on this computer. `take(doc)` copies the line and resolves { ok, sentence }; `opened(name)` runs
 * once the app was asked for (`taskId`: whose line, remembered as handed). The app opened last stands first and filled,
 * the others by their names; before the first press all are alike, three or more of them two to a row and quieter. `none()` runs when this computer has none of them:
 * the words around the empty row are the caller's. `rehearse(name)` (the review console) is told of a press instead.
 */
export function appButtons({ take, taskId = '', opened, none = null, rehearse = null }) {
    const row = el('div', 'anomalous-ai-app-row');
    const add = (app, look) => {
        const label = t('aiAppOpen', { app: app.name });
        const open = namedButton(`anomalous-ai-app-open${look}`, '', async () => {
            if (rehearse) return void rehearse(app.name);
            const { ok, sentence } = await take(row.ownerDocument);
            openApp(app, sentence);
            keep({ auto: true, ...kept(), id: app.id });
            if (taskId) handed.set(taskId, { copied: ok, app: app.name });
            opened(app.name);
        }, label);
        open.append(...(look === ' is-quiet' ? [app.name] : [icon('popout', 14), el('span', '', label)]));
        row.append(open);
    };
    void findApps().then(() => {
        const last = here.find(app => app.id === kept().id);
        if (last) add(last, ' is-last');
        for (const app of here) if (app !== last) add(app, last ? ' is-quiet' : here.length > 2 ? ' is-pair' : '');
        if (!here.length) none?.();
    });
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
