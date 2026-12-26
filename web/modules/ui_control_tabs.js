/**
 * The top of the control library: its tabs, poses, depth maps and drafts, and reading a pose or depth out of a picture with the
 * way it is done (a draft is imported as it is, so its tab has neither, and the way to Anomalous Stage in their place). Also what the shield does to an asset read from a picture the user covers.
 */
import { initialCustom, initialMode, policy } from './media_visibility.js';
import { icon } from './ui_ai_icons.js';
import { openExtractWays } from './ui_extract_way.js';
import { openStageConnect } from './ui_stage_connect.js';

const KINDS = [['pose', 'figure'], ['depth', 'combos'], ['draft', 'pencil']];

/** "show", "blur" or "hide": an asset keeps the veil of the picture it came from (api/pose_presets.py), and the shield's level decides. */
export const coverOf = item => item.veil ? policy(initialMode(), 'safe', item.veil, initialCustom()) : 'show';

function button(className, iconName, word) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = className;
    const words = document.createElement('span');
    words.className = 'anomalous-control-word';
    words.textContent = word;
    node.append(icon(iconName, 16), words);
    node.setAttribute('aria-label', word);
    return node;
}

/** `kind()`: the tab on show; `t`: its words. `onKind(kind)`: another tab pressed; `onPick()`: choose a picture to read;
 * `onScene()`: a 3D scene came while the window about Anomalous Stage was open. */
export function controlHead({ owner, kind, t, onKind, onPick, onScene }) {
    const root = document.createElement('div');
    root.className = 'anomalous-control-head';
    const tabs = document.createElement('div');
    tabs.className = 'anomalous-control-tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', t('controlTabs'));
    for (const [name, iconName] of KINDS) {
        const tab = button('anomalous-control-tab', iconName, t('controlTab_' + name));
        tab.setAttribute('role', 'tab');
        tab.dataset.kind = name;
        tab.onclick = () => onKind(name);
        tabs.append(tab);
    }
    tabs.onkeydown = event => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        const names = KINDS.map(([name]) => name), step = event.key === 'ArrowRight' ? 1 : -1;
        onKind(names[(names.indexOf(kind()) + step + names.length) % names.length]);
        tabs.querySelector(`[data-kind="${kind()}"]`).focus();
    };
    const read = button('anomalous-control-read', 'image', '');
    read.onclick = () => onPick();
    const ways = button('anomalous-control-ways', 'gear', t('extractWays'));
    ways.title = t('extractWaysHint');
    ways.onclick = () => openExtractWays(owner, kind());
    const stage = button('anomalous-control-stage', 'clapper', t('stageButton'));
    stage.title = t('stageButtonHint');
    stage.onclick = () => openStageConnect(onScene);
    const tools = document.createElement('div');
    tools.className = 'anomalous-control-tools';
    tools.append(read, ways, stage);
    root.append(tabs, tools);
    return {
        root,
        draw() {
            for (const tab of tabs.children) {
                const on = tab.dataset.kind === kind();
                tab.setAttribute('aria-selected', String(on));
                tab.tabIndex = on ? 0 : -1;
            }
            read.hidden = ways.hidden = kind() === 'draft';
            stage.hidden = !read.hidden;
            if (read.hidden) return;
            read.lastChild.textContent = read.ariaLabel = t('extractButton');
            read.title = t('extractButtonHint');
        },
    };
}
