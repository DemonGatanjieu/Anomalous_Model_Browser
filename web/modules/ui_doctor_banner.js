/**
 * The bar over the canvas from Model Check: what it put back when the workflow opened (the
 * same file under another name or folder, the person's earlier choices) with Undo, how many
 * models are still missing, how many found files can go in with one press, and a way to
 * Model Check's page for the rest. model_check_open.js checks each opened workflow; the
 * doctor page and a scan update the bar after their own checks. Closing it hides it for that
 * workflow until the page reloads; "Don't show again" stops the bar about missing models
 * (Settings → Workflows & Tools turns it back on); the put-back line still shows, so it can
 * be undone. After files went in, "Sync to saved workflow…" offers the same fix to the saved workflows
 * (ui_model_sync.js). Owners come as a function (`getOwner`): the browser is made only when needed.
 */

import { app } from "../../../scripts/app.js";
import { currentOpening } from './model_check_open.js';
import { translate as t } from './locales.js';
import { checkWorkflowModels, fixWorkflowModels, isProblem } from './model_check.js';
import { pendingFixes } from './model_check_sync.js';
import { openSyncDialog } from './ui_model_sync.js';

const HIDE_AFTER_FIX_MS = 6000;
const HIDE_AFTER_PUT_BACK_MS = 12000;
const CHECK_ON_OPEN_KEY = 'anomalous_check_on_open';
const closed = new Set();
let bar = null;
let hideTimer = 0;
let lastBanner = null;
let watchingLanguage = false;

const graphKey = () => String(app.graph?.id || '');

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(className, label, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

const ownerOf = (getOwner) => (typeof getOwner === 'function' ? getOwner() : getOwner);

/** Whether the bar about missing models shows when a workflow opens (on unless turned off). */
export function checkOnOpen() {
    try {
        return localStorage.getItem(CHECK_ON_OPEN_KEY) !== 'false';
    } catch {
        return true;
    }
}

/** Turns the bar on opening on (and checks the open workflow now) or off (and hides the bar). */
export function setCheckOnOpen(owner, on) {
    try {
        localStorage.setItem(CHECK_ON_OPEN_KEY, on ? 'true' : 'false');
    } catch { /* stays as it was for this page */ }
    if (!on) hideDoctorBanner();
    else {
        const current = currentOpening();
        checkWorkflowModels({ current }).then(entries => current() && updateDoctorBanner(owner, entries))
            .catch(error => console.warn('[AMB] Doctor: checking the open workflow failed.', error));
    }
}

export function hideDoctorBanner() {
    clearTimeout(hideTimer);
    bar?.remove();
    bar = null;
    lastBanner = null;
}

function watchLanguage() {
    if (watchingLanguage) return;
    watchingLanguage = true;
    window.addEventListener('anomalous-language-change', () => {
        if (!bar?.isConnected || !lastBanner) return;
        if (lastBanner.muted) showMuted();
        else render(lastBanner);
    });
}

/** The put-back line: how many, and why (the same file / the person's choice). */
function putBackLine(done) {
    const same = done.filter(item => item.why === 'same').length;
    const choice = done.length - same;
    const parts = [same && t('doctorPutBackSame', { count: same }), choice && t('doctorPutBackChoice', { count: choice })].filter(Boolean);
    return t('doctorPutBack', { count: done.length, parts: parts.join(t('doctorStatJoin')) });
}

function render(state) {
    const { getOwner, entries, putIn = 0, done = [], undone = 0, undo = null } = state;
    const current = state.current || currentOpening();
    if (!current()) return;
    const key = graphKey();
    const problems = checkOnOpen() ? entries.filter(isProblem) : [];
    const fixable = problems.filter(entry => entry.state === 'fixable');
    if (closed.has(key) || (!problems.length && !putIn && !done.length && !undone)) {
        hideDoctorBanner();
        return;
    }
    clearTimeout(hideTimer);
    bar = bar || el('div', 'anomalous-doctor-banner');
    bar.setAttribute('role', 'status');
    const lines = [];
    if (done.length) lines.push(putBackLine(done));
    if (undone) lines.push(t('doctorPutBackUndone', { count: undone }));
    if (putIn) lines.push(t('doctorBannerPutIn', { count: putIn }));
    if (problems.length) lines.push(t(putIn || done.length ? 'doctorBannerStill' : 'doctorBannerMissing', { count: problems.length }));
    if (fixable.length) lines.push(t('doctorBannerFixable', { count: fixable.length }));
    const copy = el('span', 'anomalous-doctor-banner-text');
    copy.append(el('strong', 'anomalous-doctor-banner-label', t('doctorBannerLabel')), lines.join(' '));
    const actions = el('span', 'anomalous-doctor-banner-actions');
    if (done.length && undo) {
        actions.append(button('anomalous-doctor-banner-btn', t('doctorUndo'), async () => {
            if (!current()) return;
            const result = await undo();
            if (!result || !current()) return;
            render({ getOwner, entries: result.entries, undone: result.count, current });
            await syncDoctorPage(getOwner, result.entries, current);
        }));
    }
    if ((done.length || putIn) && pendingFixes().length) {
        actions.append(button('anomalous-doctor-banner-btn', t('doctorSyncCards'), () => openSyncDialog(ownerOf(getOwner))));
    }
    if (fixable.length) {
        actions.append(button('anomalous-doctor-banner-btn is-main', t('doctorPutInAll', { count: fixable.length }), async () => {
            if (!current()) return;
            const count = fixWorkflowModels(fixable);
            const left = await checkWorkflowModels({ current });
            if (current()) render({ getOwner, entries: left, putIn: count, current });
        }));
    }
    if (problems.length || done.length) {
        actions.append(button('anomalous-doctor-banner-btn', t('doctorBannerShow'), () => {
            const owner = ownerOf(getOwner);
            owner?.show();
            owner?.openDoctorPage();
        }));
    }
    const close = button('anomalous-doctor-banner-close', '✕', () => {
        closed.add(key);
        hideDoctorBanner();
    });
    close.setAttribute('aria-label', t('doctorBannerClose'));
    const parts = [el('span', 'anomalous-doctor-banner-icon', '🩺'), copy, actions];
    if (problems.length) {
        const mute = button('anomalous-doctor-banner-mute', t('doctorBannerMute'), () => {
            setCheckOnOpen(ownerOf(getOwner), false);
            showMuted();
        });
        mute.title = t('doctorBannerMuteHint');
        parts.push(mute);
    }
    bar.replaceChildren(...parts, close);
    lastBanner = { ...state, current, muted: false };
    watchLanguage();
    if (!bar.isConnected) document.body.append(bar);
    if (!problems.length) hideTimer = setTimeout(hideDoctorBanner, done.length ? HIDE_AFTER_PUT_BACK_MS : HIDE_AFTER_FIX_MS);
}

/** Shows, updates or hides the bar for the entries of a check; `putIn` = just put in that many. */
export function updateDoctorBanner(getOwner, entries, putIn = 0) {
    render({ getOwner, entries, putIn });
}

/**
 * The bar after a workflow opened: what was put back (`done`) and what is still missing.
 * `undo()` takes the put-back out and answers { entries, count } for the bar that follows.
 */
export function showOpenCheck(getOwner, entries, { done = [], undo = null } = {}) {
    const current = currentOpening();
    render({ getOwner, entries, done, undo, current });
    void syncDoctorPage(getOwner, entries, current)
        .catch(error => console.warn('[AMB] Doctor: refreshing the visible page failed.', error));
}

async function syncDoctorPage(getOwner, entries, current) {
    if (document.querySelector('.anomalous-doctor-panel')?.style.display !== 'flex') return;
    const owner = ownerOf(getOwner);
    const { renderDoctorPage } = await import('./ui_doctor.js');
    if (current() && owner?.doctorPanel?.style.display === 'flex') {
        await renderDoctorPage(owner, owner.doctorPanel, { checked: entries });
    }
}

/** After "Don't show again": says where to turn it back on, then goes. */
function showMuted() {
    clearTimeout(hideTimer);
    bar?.remove();
    bar = el('div', 'anomalous-doctor-banner');
    bar.setAttribute('role', 'status');
    bar.append(el('span', 'anomalous-doctor-banner-icon', '🩺'), el('span', 'anomalous-doctor-banner-text', t('doctorBannerMuted')));
    lastBanner = { muted: true };
    document.body.append(bar);
    hideTimer = setTimeout(hideDoctorBanner, HIDE_AFTER_FIX_MS);
}

/** Hides the bar; `key` (a workflow's graph id) shows it again for that workflow (the review console's sandbox tab). */
export function clearDoctorBanner(key = '') {
    hideDoctorBanner();
    closed.delete(key);
}
