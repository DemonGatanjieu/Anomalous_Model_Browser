/**
 * The AI co-pilot with no task open (ui_copilot.js): a box to say what the AI should do, always first and ready to
 * type in. What comes under it fits who is there and what is in front. Someone no AI ever worked for sees the way to
 * their first picture step by step (ui_first_picture.js; skipped, one line on how to connect an AI), then the ways to
 * start with a sentence each (ui_copilot_home_scenes.js), until that picture is there. After that the
 * page is only the box, a few chips for the canvas in front (ai_canvas_sense.js) and the tasks worth going on with.
 * "/" in the box, or its button, lists every way to start (ui_ai_slash_list.js). A way to start picked anywhere puts
 * its sentence in the box and travels with it (ai_start_scenes.js); a strip says what it will do and leave alone.
 * Privacy is a switch in the box, so a task can be private from its first word (remembered in this browser).
 * The page is drawn once and then kept: news about tasks or the canvas changes only the part it is about, never
 * the box being typed in.
 */

import { translate as t } from './locales.js';
import { senseCanvas, watchCanvas } from './ai_canvas_sense.js';
import { fillDraft, holdsFilled, ownWords } from './ai_start_draft.js';
import { beginFirstPicture, firstPictureOn } from './ai_first_picture.js';
import { familiarity, isExample, startGroups, startOf, startSentences } from './ai_start_scenes.js';
import { taskTitle } from './ai_task_title.js';
import { taskState } from './ai_task_view.js';
import { hideButton } from './ai_hide_mark.js';
import { pictureItem } from './ui_ai_gallery_pick.js';
import { icon } from './ui_ai_icons.js';
import { slashList } from './ui_ai_slash_list.js';
import { readStarters } from './ui_ai_starter_cards.js';
import { createHomeAttach } from './ui_copilot_home_attach.js';
import { canvasChips, startRows, startStrip } from './ui_copilot_home_scenes.js';
import { startGuide } from './ui_first_picture.js';

const GO_ON = 4;
const PRIVATE_KEY = 'anomalous_copilot_start_private';

function readPrivate() {
    try { return localStorage.getItem(PRIVATE_KEY) === '1'; } catch { return false; }
}

function writePrivate(on) {
    try { localStorage.setItem(PRIVATE_KEY, on ? '1' : '0'); } catch { /* this visit only */ }
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

function button(className, label, onClick) {
    const node = el('button', className);
    node.type = 'button';
    if (label instanceof Node) node.append(label);
    else node.textContent = label;
    node.onclick = onClick;
    return node;
}

/** The tasks worth going on with: those waiting on the user, then the newest of the rest. */
function goingOn(tasks) {
    const open = tasks.filter(task => !task.removed);
    const waiting = open.filter(task => task.asks > 0 || task.gates > 0);
    const rest = open.filter(task => !waiting.includes(task));
    return [...waiting, ...rest].slice(0, GO_ON);
}

/**
 * Privacy before the first word: `toggle` (the switch) and `note` (what it does, with Hide for chosen words of
 * `field`). `base` names their classes; `short` words for a switch inside the box, whose note then shows only
 * while it is on. `changed(on)` hears a press. The canvas card's start (ui_ai_float_start.js) has the same one.
 */
export function privacySwitch(field, { base = 'anomalous-copilot-home-privacy', short = false, changed = () => {} } = {}) {
    const toggle = el('button', `${base}-switch`);
    toggle.type = 'button';
    toggle.setAttribute('role', 'switch');
    const say = el('span', `${base}-say`);
    const hide = hideButton(field, (words) => { say.textContent = words; });
    const note = el('div', `${base}-note`);
    note.append(hide, say);
    let on = readPrivate();
    const show = () => {
        toggle.setAttribute('aria-checked', String(on));
        toggle.classList.toggle('is-on', on);
        const full = t(on ? 'copilotStartPrivateOn' : 'copilotStartPrivateOff');
        toggle.replaceChildren(icon(on ? 'lock' : 'shield', 15), el('span', '', short ? t(on ? 'copilotStartPrivateShortOn' : 'copilotStartPrivateShortOff') : full));
        say.textContent = t(on ? 'copilotStartPrivateSay' : 'copilotStartPrivateOffSay');
        toggle.title = say.textContent;
        hide.hidden = !on;
        note.hidden = short && !on;
    };
    toggle.onclick = () => {
        on = !on;
        writePrivate(on);
        show();
        changed(on);
    };
    show();
    return { toggle, note, isOn: () => on };
}

/** For someone no AI ever worked for: one line, and the way to connect one. */
function connectLine(connect) {
    const line = el('div', 'anomalous-copilot-home-connect');
    const open = button('anomalous-copilot-link', t('copilotConnect'), connect);
    open.append(icon('chevronRight', 13));
    line.append(icon('plug', 16), el('span', 'anomalous-copilot-home-connect-say', t('copilotNotConnected')), open);
    return line;
}

function taskRows(tasks, ctx) {
    const list = el('div', 'anomalous-copilot-home-tasks');
    list.append(el('div', 'anomalous-copilot-home-label', t('copilotGoOn')));
    for (const task of tasks) {
        const status = taskState(task);
        const row = button(`anomalous-copilot-home-task is-${task.asks > 0 ? 'asks' : status}`, '', () => ctx.open(task.id));
        row.append(el('span', 'anomalous-copilot-home-task-dot'), el('span', 'anomalous-copilot-home-task-name', taskTitle(task)),
            el('span', 'anomalous-copilot-home-task-state', task.asks > 0 ? t('aiCountAsks', { count: task.asks }) : t(`aiState_${status}`)));
        list.append(row);
    }
    list.append(button('anomalous-copilot-link', t('copilotAllTasks'), ctx.allTasks));
    return list;
}

/** Who is there (familiarity); on the way to their first picture they stay new, whatever an AI app did in its own chat. */
function whoIsThere({ tasks, read }) {
    const who = familiarity(tasks, read);
    if (read === true) beginFirstPicture(who);
    return who !== 'wait' && firstPictureOn() ? 'new' : who;
}

/**
 * Draws the start into `box`. `ctx`: {tasks (summaries, newest first), read (false until they were read, 'failed'),
 * connected, draft (ai_start_draft.js, kept by the caller), start(text, {start, secret, refs, notes}), open(id),
 * allTasks(), connect(), voice(), form(id, seed)}. Returns {update({tasks, read, connected}), focus(), dispose()}.
 */
export function drawHome(box, ctx) {
    const draft = ctx.draft || { text: '', filled: '', start: '', pictures: [], notes: [] };
    let now = { tasks: ctx.tasks, read: ctx.read ?? true, connected: ctx.connected };
    let known = whoIsThere(now);
    let settled = false; // after the first news (the list just read, not the one kept from before) the page keeps its shape: the box does not jump
    let starters = null; // the server's word on downloads, models and saved workflows; read for the first strip or row
    let asked = false;

    const page = el('div', 'anomalous-copilot-home');
    const holders = Object.fromEntries(['title', 'strip', 'guide', 'connect', 'canvas', 'tasks', 'starts'].map(name => [name, el('div', 'anomalous-copilot-home-part')]));
    const place = (name, node) => { // an empty part takes no room
        holders[name].replaceChildren(...(node ? [node] : []));
        holders[name].hidden = !node;
    };

    const field = el('textarea', 'anomalous-copilot-home-input');
    field.rows = 2;
    field.maxLength = 1000;
    field.placeholder = t('copilotHomePlaceholder');
    field.setAttribute('aria-label', t('copilotHomeTitle'));
    field.value = draft.text || '';
    const ask = el('div', 'anomalous-copilot-home-ask');
    const attach = createHomeAttach(ask, field, draft, () => drawStrip());
    const secret = () => privacy.isOn();
    const privacy = privacySwitch(field, { short: true, changed: () => {
        if (draft.start !== 'error' || !holdsFilled(draft)) return;
        write(startSentences('error', { why: canvas.now().why, secret: secret() })[0]); // the failure's words go, or come back
    } });

    function write(sentence, example = false) {
        field.value = fillDraft(draft, sentence, example);
    }

    function drawStrip() {
        const start = startOf(draft.start);
        if (!start || (start.ask && start.scene === 'canvas')) {
            place('strip', null);
            return drawConnect();
        }
        if (!asked) {
            asked = true;
            void readStarters().then((data) => {
                starters = data;
                if (page.isConnected) drawStrip();
            });
        }
        const sentences = startSentences(start.id);
        const next = sentences[(sentences.indexOf(draft.filled) + 1) % sentences.length];
        place('strip', startStrip(start, starters, {
            drop: () => { draft.start = ''; drawStrip(); markRow(); field.focus(); },
            picture: start.scene === 'picture' && !draft.pictures.length ? () => attach.pickPicture() : null,
            another: sentences.length > 1 && holdsFilled(draft) ? () => { write(next); drawStrip(); field.focus(); } : null,
            form: () => ctx.form?.(start.scene, seed()),
        }));
        drawConnect();
    }

    const seed = () => ({ text: field.value.trim(), picture: draft.pictures[0] || null });

    function markRow() {
        for (const row of holders.starts.querySelectorAll('.anomalous-copilot-home-start')) {
            const on = row.dataset.start === draft.start;
            row.classList.toggle('is-on', on);
            if (on) row.hidden = false;
        }
    }

    /** A way to start was pressed; `typed`: from "/…" in the box, which is the list's and not the user's words. */
    function pick(start, typed = false) {
        if (typed) Object.assign(draft, { text: '', filled: '' });
        if (typed) field.value = '';
        if (start.id === 'voice') return ctx.voice?.();
        if (start.form) return ctx.form?.(start.id, seed());
        const sense = senseCanvas();
        draft.start = start.id;
        write(startSentences(start.id, { why: sense.why, secret: secret() })[0], isExample(start.id));
        if (start.ask && start.scene === 'picture' && sense.picture) attach.add(pictureItem({ type: 'image', folder: 'output', ...sense.picture }, true));
        drawStrip();
        markRow();
        field.focus();
        const colon = start.id === 'change' && holdsFilled(draft) ? draft.filled.search(/[\uff1a:]/) : -1;
        field.setSelectionRange?.(colon < 0 ? field.value.length : field.value.length - draft.filled.length + colon + 1, field.value.length); // what to change is the user's to say
    }

    function send() {
        const text = field.value.trim();
        if (!text && !attach.hasItems()) return field.focus();
        if (startOf(draft.start)?.scene === 'picture' && !draft.pictures.length) return attach.pickPicture(); // the gallery opens: one is needed
        go.disabled = true;
        void Promise.resolve(ctx.start(text || attach.defaultTitle(), { start: draft.start, secret: secret(), ...attach.read() })).finally(() => { go.disabled = false; });
    }

    const go = button('anomalous-copilot-home-go', icon('arrowUp', 18), send);
    go.title = t('copilotHomeGo');
    go.setAttribute('aria-label', t('copilotHomeGo'));
    const slashBtn = button('anomalous-copilot-home-slash', el('b', '', '/'), null);
    slashBtn.append(el('span', '', t('aiSlashButton')));
    slashBtn.title = t('aiSlashTip');
    const bar = el('div', 'anomalous-copilot-home-bar');
    bar.append(attach.plusBtn, slashBtn, privacy.toggle, go);
    ask.append(attach.tray, field, bar, attach.fileInput);
    const list = slashList(field, ask, { button: slashBtn, groups: typed => startGroups(senseCanvas(), typed), pick, opened: () => attach.closePanels(),
        within: () => ask.closest?.('.anomalous-copilot-body') });
    field.addEventListener('input', () => {
        const had = holdsFilled(draft);
        draft.text = field.value;
        const start = startOf(draft.start);
        if (start?.ask && start.scene === 'canvas' && !draft.text.includes(draft.filled)) draft.start = ''; // the ask was written over: the words are the user's
        if (had !== holdsFilled(draft)) drawStrip();
        else if (firstPictureOn()) drawConnect(); // "write one thing" is "send it" now
    });
    field.addEventListener('keydown', (event) => {
        event.stopPropagation(); // typing here is not the canvas's shortcuts
        if (list.keydown(event)) return;
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
            event.preventDefault();
            go.click();
        }
    });

    // --- the parts under the box ---------------------------------------------------------------------

    /** Draws a part again once the pointer is off it: what is about to be pressed does not move. */
    const calmly = (name, draw) => {
        if (!holders[name].matches?.(':hover')) return draw();
        holders[name].addEventListener('pointerleave', draw, { once: true });
    };
    const newcomer = () => known === 'new';

    function drawConnect() { // not between the box and what it is about to do: the task just made says how to connect too
        const guideWasHidden = holders.guide.hidden;
        const came = Boolean(now.connected || starters?.app || starters?.came);
        const before = holders.guide.firstChild;
        const guide = newcomer() ? startGuide({ tasks: now.tasks, connected: came, writing: Boolean(field.value.trim()) },
            { connect: ctx.connect, open: ctx.open, changed: drawConnect }, before) : null;
        if (!guide || guide !== before) place('guide', guide);
        page.dataset.next = guide?.dataset.next || ''; // what the guide's step means is lit
        place('connect', newcomer() && !guide && !came && holders.strip.hidden ? connectLine(ctx.connect) : null);
        if (holders.guide.hidden !== guideWasHidden) drawStarts(canvas.now());
    }

    function drawCanvas(sense) {
        const rows = newcomer() && sense.state === 'empty'; // the rows under it say the same and more
        place('canvas', known === 'wait' || rows ? null : canvasChips(sense, newcomer(), pick));
    }

    let shownTasks = '';
    function drawTasks() {
        const tasks = goingOn(now.tasks);
        const sign = JSON.stringify(tasks.map(task => [task.id, taskTitle(task), taskState(task), task.asks]));
        if (sign === shownTasks) return;
        shownTasks = sign;
        place('tasks', tasks.length ? taskRows(tasks, ctx) : null);
    }

    let startsExpanded = false;
    function drawStarts(sense) {
        if (!newcomer()) return place('starts', null);
        const guideShown = !holders.guide.hidden;
        const fold = guideShown && !startsExpanded;
        const sign = JSON.stringify([sense.state === 'empty', guideShown, fold, draft.start]);
        if (holders.starts.dataset.sign === sign) return;
        holders.starts.dataset.sign = sign;
        const node = startRows(sense, draft.start, start => pick(start));
        if (guideShown && node) {
            const items = [...node.querySelectorAll('.anomalous-copilot-home-start')];
            const keep = new Set(items.slice(0, 3).map(row => row.dataset.start));
            if (typeof ctx.voice === 'function') keep.add('voice');
            if (draft.start) keep.add(draft.start);
            if (items.some(row => !keep.has(row.dataset.start))) {
                if (fold) items.forEach((row) => { if (!keep.has(row.dataset.start)) row.hidden = true; });
                const more = button('anomalous-copilot-home-more-btn', t(fold ? 'copilotHomeMoreStarters' : 'copilotHomeLessStarters'), () => {
                    startsExpanded = !startsExpanded;
                    drawStarts(canvas.now());
                });
                more.setAttribute('aria-expanded', String(!fold));
                node.append(more);
            }
        }
        place('starts', node);
    }

    function drawUnder() {
        const sense = canvas.now();
        place('title', newcomer() ? el('h2', 'anomalous-copilot-home-title', t('copilotHomeTitle')) : null);
        drawConnect();
        drawCanvas(sense);
        drawTasks();
        drawStarts(sense);
    }

    const canvas = watchCanvas((sense) => {
        drawCanvas(sense);
        drawStarts(sense);
    }, () => ['canvas', 'starts'].some(name => holders[name].matches?.(':hover')));

    page.append(holders.title, ask, attach.status, privacy.note, holders.strip, holders.guide, holders.connect, holders.canvas, holders.tasks, holders.starts);
    box.replaceChildren(page);
    drawStrip();
    drawUnder();
    const focus = () => field.focus({ preventScroll: true });
    requestAnimationFrame(focus);
    return {
        update(next) {
            now = { ...now, ...next };
            const was = known;
            if (!settled) known = whoIsThere(now);
            settled ||= now.read !== false;
            if (known !== was) return drawUnder();
            drawConnect();
            calmly('tasks', drawTasks);
        },
        focus,
        dispose() {
            canvas.stop();
            list.dispose();
            attach.dispose();
        },
    };
}
