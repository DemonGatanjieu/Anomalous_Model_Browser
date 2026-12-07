/** The "Show file names" tick (model_names.js): shows each model by its file name on every page, or by its name and version. */

import { translate as t } from './locales.js';
import { onModelNamesChange, setShowsFileNames, showsFileNames } from './model_names.js';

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

/** The same switch as a chip (pressed while file names show), for bars of chips like the models page's. */
export function modelNameChip(className) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = className;
    chip.title = t('modelNamesShowFilesHint');
    chip.textContent = t('modelNamesShowFiles');
    const paint = () => chip.setAttribute('aria-pressed', String(showsFileNames()));
    paint();
    chip.onclick = () => setShowsFileNames(!showsFileNames());
    const stop = onModelNamesChange(() => (chip.isConnected ? paint() : stop()));
    return chip;
}
