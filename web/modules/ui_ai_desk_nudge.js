/**
 * Leading the user to the desktop window (ui_ai_float_pip.js) at the moment a person feels the need for it, never
 * as a paragraph on the page: with the co-pilot or the canvas card in sight they went to another app (their AI
 * app's chat, a terminal) for a while and came back. Then a small bubble points at the desktop window's button,
 * with one press to go there. Once per visit, three times at most, and never again once the user went to the
 * desktop window by any button or said Got it (kept in this browser). The co-pilot and the canvas card register
 * as surfaces: whether they are in sight now, and how they show the bubble. Back on the canvas from the desktop
 * window, deskBackBar is the bar that leads there again in one press. A browser without the desktop window gets
 * none of it.
 */

import { resolveLocale, translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { isDesktopPipOpen, supportsDesktopPip } from './ui_ai_float_pip.js';

const KEY = 'anomalous_ai_desk_nudge';
const MAX_SHOWN = 3;
const AWAY_MS = 4000; // a glance at another window is not going there
const surfaces = [];
let leftAt = 0;
let shownThisVisit = false;
let stopAside = null; // ends the listeners that take the bubble away on a press elsewhere or Esc

function read() {
    try {
        const kept = JSON.parse(localStorage.getItem(KEY) || '{}');
        return kept && typeof kept === 'object' ? kept : {};
    } catch {
        return {};
    }
}

function write(kept) {
    try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* the bubble may come once more */ }
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

/** Whether leading there still makes sense: the browser has the window, it is not open, the user did not go or say no. */
function wanted() {
    const kept = read();
    return supportsDesktopPip() && !isDesktopPipOpen() && !kept.done && (kept.shown || 0) < MAX_SHOWN;
}

/** Went there, or said Got it: no bubble ever again. */
function settle() {
    write({ ...read(), done: true });
    clearDeskNudge();
}

function left() {
    if (!shownThisVisit && wanted() && surfaces.some(surface => surface.active())) leftAt = Date.now();
}

function back() {
    const away = leftAt ? Date.now() - leftAt : 0;
    leftAt = 0;
    if (away < AWAY_MS || shownThisVisit || !wanted()) return;
    const surface = surfaces.find(item => item.active());
    if (!surface) return;
    shownThisVisit = true;
    const kept = read();
    write({ ...kept, shown: (kept.shown || 0) + 1 });
    surface.show();
}

/** Once per surface: `active()` (it is in sight with something worth watching), `show()` (draws the bubble). */
export function registerDeskSurface(surface) {
    surfaces.push(surface);
    if (surfaces.length > 1) return;
    window.addEventListener('blur', left);
    window.addEventListener('focus', back);
    window.addEventListener('anomalous-ai-desk-opened', settle); // the desktop window opened, by whichever button
}

/** Takes the bubble away, and the glow of the button it pointed at. */
export function clearDeskNudge() {
    stopAside?.();
    stopAside = null;
    document.querySelectorAll('.anomalous-ai-desk-nudge').forEach(node => node.remove());
    document.querySelectorAll('.is-desk-nudged').forEach(node => node.classList.remove('is-desk-nudged'));
}

/** A press anywhere but the bubble, or Esc, takes it away for now (it may come once more on a later visit). */
function awayOnAside(box) {
    const press = (event) => { if (!box.contains(event.target)) clearDeskNudge(); };
    const key = (event) => { if (event.key === 'Escape') clearDeskNudge(); };
    document.addEventListener('pointerdown', press, true); // before the co-pilot or the canvas keep it to themselves
    document.addEventListener('keydown', key, true);
    stopAside = () => {
        document.removeEventListener('pointerdown', press, true);
        document.removeEventListener('keydown', key, true);
    };
}

/**
 * The bubble: what the desktop window does for someone who just came back from another app, "Put it on the
 * desktop" (`go()`, from this press: the browser asks for the window then) and Got it. `button`: the desktop
 * window's button, which glows meanwhile; with `host` (positioned) the bubble points at it from under it,
 * without, it is a line for the canvas card's body. A press elsewhere or Esc takes it away.
 */
export function deskNudge(go, { button = null, host = null } = {}) {
    clearDeskNudge();
    const box = el('div', `anomalous-ai-desk-nudge${button && host ? ' is-pointing' : ''}`);
    box.setAttribute('role', 'status');
    const lead = el('div', 'anomalous-ai-desk-nudge-lead');
    lead.append(icon('popout', 15), el('span', 'anomalous-ai-desk-nudge-title', t('aiDeskNudgeTitle')));
    const put = el('button', 'anomalous-ai-desk-nudge-go', t('aiDeskNudgeGo'));
    put.type = 'button';
    put.onclick = () => {
        clearDeskNudge();
        go();
    };
    const no = el('button', 'anomalous-ai-desk-nudge-no', t('aiFirstHintDone'));
    no.type = 'button';
    no.onclick = settle;
    const actions = el('div', 'anomalous-ai-desk-nudge-actions');
    actions.append(put, no);
    box.append(lead, el('div', 'anomalous-ai-desk-nudge-say', t('aiDeskNudgeSay')), actions);
    awayOnAside(box);
    button?.classList.add('is-desk-nudged');
    if (button && host) {
        const at = button.getBoundingClientRect();
        const room = host.getBoundingClientRect();
        const right = Math.max(8, Math.round(room.right - at.right - 8));
        box.style.top = `${Math.round(at.bottom - room.top + 10)}px`;
        box.style.right = `${right}px`;
        // The little arrow on the bubble's top edge, right under the button's middle.
        box.style.setProperty('--nudge-arrow', `${Math.max(10, Math.round(room.right - (at.left + at.width / 2)) - right - 7)}px`);
        host.append(box);
    }
    return box;
}

/**
 * Back on the canvas from the desktop window (the co-pilot, or the canvas card): a bar right under the head,
 * "Back on the canvas", a clear "Back to the desktop window" (`go()`, from this press) and × (`close()`).
 */
export function deskBackBar(go, close) {
    const bar = el('div', 'anomalous-ai-desk-back');
    bar.dataset.lang = resolveLocale();
    bar.setAttribute('role', 'status');
    const say = el('span', 'anomalous-ai-desk-back-say', t('aiDeskBackSay'));
    const back = el('button', 'anomalous-ai-desk-back-go');
    back.type = 'button';
    back.append(icon('popout', 15), el('span', '', t('aiDeskBackGo')));
    back.onclick = () => {
        bar.remove();
        go();
    };
    const no = el('button', 'anomalous-ai-desk-back-close');
    no.type = 'button';
    no.append(icon('close', 13));
    no.title = t('aiDeskBackClose');
    no.setAttribute('aria-label', no.title);
    no.onclick = () => {
        bar.remove();
        close();
    };
    bar.append(icon('pip', 15), say, back, no);
    return bar;
}
