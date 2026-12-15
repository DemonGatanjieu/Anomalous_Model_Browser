/** Which base families can follow a pose here: a quiet button with one dot, and a small window with each family's state and downloads. */
import { translate as t } from './locales.js';
import { aiWindow } from './ui_ai_connect.js';
import { recommendedModels } from './ui_ai_blocks.js';
import { POSE_FAMILIES, familyOfBase } from './pose_library.js';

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

export function poseModels(owner, scope) {
    let control = {}, block = null, closeWindow = null;
    const open = el('button', 'anomalous-pose-bar-button anomalous-pose-models-button');
    open.type = 'button';
    open.onclick = () => show();
    const dot = el('span', 'anomalous-pose-models-dot');
    open.append(dot, el('span', 'anomalous-pose-bar-word', t('poseModels')));
    scope.onDispose(() => closeWindow?.());

    async function lack(box, family) {
        box.hidden = false;
        box.replaceChildren(el('div', 'anomalous-pose-lack-head', t('poseLackHead', { family })));
        try {
            if (!block) {
                const response = await fetch('/anomalous/ai_blocks', { signal: scope.signal });
                const data = await response.json();
                block = (data.blocks || []).find(item => item.name === 'control_pose_preset') || { recommended: [] };
            }
        } catch {
            if (scope.signal.aborted) return;
            block = { recommended: [] };
        }
        const models = recommendedModels(block, owner, model => familyOfBase(model.base) === family);
        box.append(models || el('div', 'anomalous-pose-lack-none', t('poseLackNone')),
            el('div', 'anomalous-pose-lack-none', t('poseLackAfter')));
    }

    /** The window; with `family`, that family's downloads open at once. */
    function show(family) {
        closeWindow?.();
        const info = el('div', 'anomalous-pose-models');
        const box = el('div', 'anomalous-pose-lack');
        box.hidden = true;
        const pills = el('div', 'anomalous-pose-status');
        for (const name of POSE_FAMILIES) {
            const ready = control?.[name]?.available;
            const pill = ready ? el('span', 'anomalous-pose-pill is-ready', `${name} · ${t('poseStatusReady')}`)
                : button('anomalous-pose-pill is-missing', `${name} · ${t('poseStatusMissing')}`, () => lack(box, name));
            pill.title = ready ? control[name].model || '' : t('poseStatusMissingHint');
            pills.append(pill);
        }
        info.append(pills, box);
        closeWindow = aiWindow(t('poseStatusLabel'), info, () => { closeWindow = null; });
        if (family) void lack(box, family);
    }

    /** The families' state from the library list. */
    function update(next) {
        control = next || {};
        const missing = POSE_FAMILIES.filter(name => !control[name]?.available);
        dot.classList.toggle('is-missing', missing.length > 0);
        open.title = missing.length ? t('poseModelsMissing', { families: missing.join(' · ') }) : t('poseModelsReady');
    }
    return { button: open, update, show };
}
