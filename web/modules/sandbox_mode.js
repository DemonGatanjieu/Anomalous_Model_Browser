/**
 * The sandbox (api/sandbox.py): AMB works on a copy of what it keeps, the prompt library, recipes,
 * combos, saved workflows, job sheets and AI tasks, and leaving throws the copy away. Settings ->
 * Help has the switch (sandboxGroup), and so does ComfyUI's menu (Extensions -> Anomalous Model
 * Browser). While it is on, a dashed line runs round the whole window and a tag at the bottom
 * says so, with the way out: the user never forgets where their saves go. Switching reloads the
 * page, so every panel reads the folders it now works on. Changes that would reach outside the
 * copy (model files, downloads, settings) are refused by the server with a message saying why.
 */

import { translate as t } from './locales.js';
import { anomalousAlert, anomalousConfirm } from './ui_dialog.js';

const state = { on: false, since: null };
let switching = false;

export const inSandbox = () => state.on;

function since() {
    if (!state.since) return '';
    const at = new Date(state.since * 1000);
    return at.toLocaleString(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function mark() {
    document.documentElement.classList.toggle('anomalous-sandbox-on', state.on);
    document.querySelector('.anomalous-sandbox-frame')?.remove();
    document.querySelector('.anomalous-sandbox-tag')?.remove();
    if (!state.on) return;
    const frame = document.createElement('div');
    frame.className = 'anomalous-sandbox-frame';
    frame.setAttribute('aria-hidden', 'true');
    const tag = document.createElement('div');
    tag.className = 'anomalous-sandbox-tag';
    tag.setAttribute('role', 'status');
    const words = document.createElement('span');
    words.textContent = t('sandboxTag', { since: since() });
    const leave = document.createElement('button');
    leave.type = 'button';
    leave.dataset.ambSandboxSwitch = '';
    leave.textContent = t('sandboxLeave');
    leave.onclick = () => void switchSandbox(false);
    tag.append(words, leave);
    document.body.append(frame, tag);
}

/** Reads whether the sandbox is on and marks the window (once, when ComfyUI's page opens). */
export async function loadSandbox() {
    try {
        const response = await fetch('/anomalous/sandbox', { cache: 'no-store' });
        if (!response.ok) return;
        Object.assign(state, await response.json());
    } catch {
        return; // an older server: no sandbox
    }
    mark();
}

/** Enters (`on`) or leaves the sandbox after the user agrees; reloads the page when it switched. */
export async function switchSandbox(on = !state.on) {
    if (switching || on === state.on) return;
    switching = true;
    let restoreNotice;
    let controls = [];
    let reloading = false;
    try {
        const agreed = await anomalousConfirm(t(on ? 'sandboxEnterAsk' : 'sandboxLeaveAsk'), t(on ? 'sandboxEnterTitle' : 'sandboxLeaveTitle'),
            { okLabel: t(on ? 'sandboxEnter' : 'sandboxLeave'), okClass: on ? 'anomalous-btn-primary' : 'anomalous-btn-danger' });
        if (!agreed) return;
        controls = [...document.querySelectorAll('[data-amb-sandbox-switch]:enabled')];
        for (const button of controls) button.disabled = true;
        const existing = document.querySelector('.anomalous-sandbox-tag > span');
        const notice = existing || document.createElement('div');
        const previous = notice.textContent;
        if (!existing) {
            notice.className = 'anomalous-sandbox-tag';
            notice.setAttribute('role', 'status');
            document.body.append(notice);
        }
        notice.textContent = t(on ? 'sandboxEntering' : 'sandboxLeaving');
        restoreNotice = () => {
            if (existing) notice.textContent = previous;
            else notice.remove();
        };
        const response = await fetch('/anomalous/sandbox', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ on }) }).catch(() => null);
        if (!response?.ok) {
            restoreNotice();
            restoreNotice = null;
            await anomalousAlert(t(response?.status === 409 ? 'sandboxBusy' : 'sandboxFailed'), t(on ? 'sandboxEnterTitle' : 'sandboxLeaveTitle'));
            return;
        }
        location.reload();
        reloading = true;
    } finally {
        if (!reloading) {
            restoreNotice?.();
            for (const button of controls) button.disabled = false;
            switching = false;
        }
    }
}

/** Settings -> Help: what the sandbox is, and its switch. */
export function sandboxGroup({ group, row, button }) {
    const label = t(state.on ? 'sandboxLeave' : 'sandboxEnter');
    const control = button(`anomalous-scan-small-btn ${state.on ? 'anomalous-scan-secondary' : 'anomalous-scan-primary'}`, label,
        () => void switchSandbox());
    control.dataset.ambSandboxSwitch = '';
    return group('sandboxTitle', row(state.on ? 'sandboxOnRow' : 'sandboxOffRow', 'sandboxHelp', control));
}
