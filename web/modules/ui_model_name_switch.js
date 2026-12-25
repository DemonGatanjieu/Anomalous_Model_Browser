/**
 * The "Show file names" switch (model_names.js) and the names it switches: the switch as a tick or a
 * chip, and `paintModelName`, which names a model value in place on any page (its AMB name and version
 * once the model index is read, again on every switch), so a page drawn at once needs no waiting.
 */

import { translate as t } from './locales.js';
import { scanIcon } from './scan_icons.js';
import { modelIndex, modelInFolder, modelName, nameForValue, onModelNamesChange, setShowsFileNames, showsFileNames } from './model_names.js';

/** The tick, with `className` on its label; it follows a switch made elsewhere. */
export function modelNameSwitch(className) {
    const label = document.createElement('label');
    label.className = className;
    label.title = t('modelNamesShowFilesHint');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = showsFileNames();
    box.onchange = () => setShowsFileNames(box.checked);
    const stop = onModelNamesChange(() => {
        if (!label.isConnected) stop();
        else box.checked = showsFileNames();
    });
    label.append(box, document.createTextNode(t('modelNamesShowFiles')));
    return label;
}

/** The same switch as a compact labeled button (pressed while file names show), for the models page's bar. */
export function modelNameChip(className) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `${className} has-label`;
    chip.title = `${t('modelNamesShowFiles')} · ${t('modelNamesShowFilesHint')}`;
    chip.setAttribute('aria-label', t('modelNamesShowFiles'));
    const label = document.createElement('span');
    label.className = 'anomalous-model-btn-label';
    label.textContent = t('modelNamesShowFilesShort');
    chip.append(scanIcon('fileName'), label);
    const paint = () => chip.setAttribute('aria-pressed', String(showsFileNames()));
    paint();
    chip.onclick = () => setShowsFileNames(!showsFileNames());
    const stop = onModelNamesChange(() => (chip.isConnected ? paint() : stop()));
    return chip;
}

const PAINTED = 'ambModelValue'; // dataset key: the model value an element names
let found = null;
let listening = false;

function repaint(element) {
    const value = element.dataset[PAINTED];
    const meta = element.ambModelMeta;
    if (meta || element.dataset.ambModelFolder) {
        const model = modelInFolder(found, value, element.dataset.ambModelFolder);
        const current = model && { custom_name: model.name, name: model.civitai_name, version_name: model.version_name };
        element.textContent = current || meta || showsFileNames()
            ? modelName(current || meta, value) : element.dataset.ambModelPlain;
    } else {
        element.textContent = nameForValue(found, value) || nameForValue(found, element.dataset.ambModelOther) || element.dataset.ambModelPlain;
    }
}

const repaintAll = () => document.querySelectorAll('[data-amb-model-value]').forEach(repaint);

/**
 * Names the model value `value` ("Anima\\file.safetensors") in `element`: what it says now (`plain`, by
 * default its text) until the index is read, then the model's AMB name and version, or `plain` for a
 * file not here and while file names show. `other`: where the same file lies else, to name it by when it is
 * not under `value`. The full value is its tooltip. Returns `element`.
 */
export function paintModelName(element, value, plain = element.textContent, { folder, meta, other } = {}) {
    if (typeof value !== 'string' || !value) return element;
    element.dataset[PAINTED] = value;
    element.dataset.ambModelPlain = plain;
    if (folder) element.dataset.ambModelFolder = folder;
    if (other) element.dataset.ambModelOther = other;
    if (meta) element.ambModelMeta = meta;
    element.title = value;
    if (!listening) {
        listening = true;
        onModelNamesChange(repaintAll);
    }
    repaint(element);
    modelIndex().then((index) => {
        found = index;
        if (element.isConnected) repaint(element);
    }, () => { /* without the index the plain name stays */ });
    return element;
}
