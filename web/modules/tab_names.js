/**
 * What the Tab list says and in which language (tab_complete.js, tab_ghost.js): AMB's, which follows ComfyUI's, or all in English
 * with ComfyUI's own English names of the nodes, for who goes by an English tutorial (Settings -> Look & Interaction, kept in this browser).
 */

import { comfyLocale } from './interface_settings.js';
import { normalizeLocale, resolveLocale, translate } from './locales.js';
import { nodeLabel } from './node_labels.js';

const KEY = 'anomalous_tab_english';
let names = null; // {node type: ComfyUI's English name}, read once they are wanted

/** Whether the list has another language to switch from. */
export const canSwitch = () => resolveLocale() !== 'en' || (normalizeLocale(comfyLocale()) || comfyLocale() || 'en') !== 'en';
export const tabInEnglish = () => canSwitch() && localStorage.getItem(KEY) === 'true';
export const setTabEnglish = on => localStorage.setItem(KEY, String(on));

/** The language the list is in. */
export const tabLanguage = () => (tabInEnglish() ? 'en' : resolveLocale());
export const say = (key, params) => translate(key, params, tabLanguage());

/** Has the English names at hand when the list is in English; without them the nodes keep the names they have on the canvas. */
export async function readNames() {
    if (names || !tabInEnglish()) return;
    try {
        const response = await fetch('/anomalous/next_nodes?names=1');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        names = await response.json();
    } catch (error) {
        console.warn('[AMB] Tab: no English names:', error);
    }
}

/** AMB's plain name of a node, where ComfyUI speaks a language AMB does; elsewhere ComfyUI's own names are the ones understood. */
const plainName = type => (!comfyLocale() || normalizeLocale(comfyLocale()) ? nodeLabel(type) : '');

/** What a node is called: AMB's plain name for the common ones, else ComfyUI's. */
export const calledNode = ({ type, title }) => (tabInEnglish() ? names?.[type] : plainName(type)) || title || type;

/** What the input named `input` of `node` is called on the canvas. */
export function calledInput(node, input) {
    const socket = tabInEnglish() ? null : node.inputs?.find(item => item.name === input);
    return socket?.label || socket?.localized_name || input;
}

/** `rows` with those of one name told apart: by what ComfyUI's title has in brackets (「采样算法（SD3）」), else by the node's type. */
export function apart(rows) {
    const tail = row => /[（(]([^（()）]+)[）)]\s*$/.exec(LiteGraph.registered_node_types[row.type]?.title || '')?.[1] || '';
    return rows.map((row) => {
        const same = row.type ? rows.filter(other => other.type && other.name === row.name) : [];
        if (same.length < 2) return row;
        const what = new Set(same.map(tail)).size === same.length ? tail(row) : row.type;
        return what ? { ...row, name: say('tabApart', { name: row.name, what }) } : row;
    });
}
