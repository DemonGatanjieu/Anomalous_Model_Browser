/**
 * The default combo's LoRA node (放到画布时 LoRA 用哪种节点), beside its models' heading: ComfyUI's own or an installed
 * third-party one (lora_nodes.js). A node this ComfyUI lacks is listed only while the combo still uses it, marked.
 */

import { translate as t } from './locales.js';
import { LORA_NODES, isInstalled, loraNodeKind } from './lora_nodes.js';
import { el } from './ui_dom.js';

/** `onChange()` saves the combo after `data.loraNode` changed. Null when there is no choice. */
export function createLoraNodeChoice(data, onChange) {
    const current = loraNodeKind(data.loraNode);
    const kinds = LORA_NODES.filter(kind => isInstalled(kind) || kind === current);
    if (kinds.length < 2) return null;
    const row = el('label', 'amb-combo-lora-node', t('comboLoraNodeLabel'));
    const select = el('select', 'anomalous-ps-gloss');
    select.append(...kinds.map((kind) => {
        const option = el('option', '', isInstalled(kind) ? t(kind.labelKey) : `${t(kind.labelKey)}${t('comboLoraNodeMissingMark')}`);
        option.value = kind.id;
        return option;
    }));
    select.value = current.id;
    select.title = t(current.hintKey);
    select.onchange = () => {
        data.loraNode = select.value;
        select.title = t(loraNodeKind(select.value).hintKey);
        onChange();
    };
    row.append(select);
    return row;
}
