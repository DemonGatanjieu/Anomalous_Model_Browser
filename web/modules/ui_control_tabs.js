/**
 * The top of the control library: its tabs, poses, depth maps and drafts, the switch for the figures' bodies, a new skeleton or the one on
 * the canvas to change, and reading a pose or depth out of a picture with the way it is done (a draft is imported as it is, so its tab has neither, and the way to Anomalous Stage in their place). Also what the shield does to an asset read from a picture the user covers.
 */
import { initialCustom, initialMode, policy } from './media_visibility.js';
import { icon } from './ui_ai_icons.js';
import { bodySwitch } from './ui_pose_drawing.js';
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

/** Marks `node` as still being tried out; `hint` says what it is good for meanwhile. */
function beta(node, t, hint) {
    const tag = document.createElement('span');
    tag.className = 'anomalous-control-beta';
    tag.textContent = t('controlBeta');
    node.append(tag);
    node.title = t(hint);
    node.setAttribute('aria-label', `${node.getAttribute('aria-label')} (${t('controlBeta')})`);
}

/** `kind()`: the tab on show; `t`: its words. `onKind(kind)`: another tab pressed; `onPick()`: choose a picture to read; `onNew()`: a new
 * skeleton; `onPlaced(node)`: change the one in this node on the canvas; `onScene()`: a 3D scene came while the window about Anomalous Stage was open. */
export function controlHead({ owner, kind, t, onKind, onPick, onNew, onPlaced, onScene }) {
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
        if (name === 'draft') beta(tab, t, 'controlBetaHint_draft');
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
    beta(stage, t, 'controlBetaHint_stage');
    stage.onclick = () => openStageConnect(onScene);
    const body = bodySwitch('anomalous-control-body', t('poseBody'), t('poseBodyTip'));
    let used = null; // the node on the canvas with a skeleton in it
    const placed = button('anomalous-control-new anomalous-control-placed', 'pencil', t('posePlacedEdit'));
    placed.title = t('posePlacedEditTip');
    placed.onclick = () => onPlaced(used);
    const fresh = button('anomalous-control-new', 'plus', t('poseNew'));
    fresh.title = t('poseNewTip');
    fresh.onclick = () => onNew();
    const tools = document.createElement('div');
    tools.className = 'anomalous-control-tools';
    tools.append(body.node, placed, fresh, read, ways, stage);
    root.append(tabs, tools);
    return {
        root,
        /** What the canvas has in use now: ui_pose_actions' swap. */
        canvas(swap) {
            used = kind() === 'pose' && swap?.node || null;
            placed.hidden = !used;
        },
        draw() {
            for (const tab of tabs.children) {
                const on = tab.dataset.kind === kind();
                tab.setAttribute('aria-selected', String(on));
                tab.tabIndex = on ? 0 : -1;
            }
            body.paint();
            body.node.hidden = fresh.hidden = kind() !== 'pose';
            placed.hidden = kind() !== 'pose' || !used;
            read.hidden = ways.hidden = kind() === 'draft';
            stage.hidden = !read.hidden;
            if (read.hidden) return;
            read.lastChild.textContent = read.ariaLabel = t('extractButton');
            read.title = t('extractButtonHint');
        },
    };
}
