/**
 * Choosing a draft where one goes in (Home's box, ui_home_draw.js): the control library's drafts as a grid in a window, the
 * newest first, a press takes one. More ways in over them, a picture of the user's own, one the AI draws, or a pose of the
 * library instead; with no
 * draft yet, the same start as the library's drafts tab (ui_draft_empty.js). What comes in is kept in the library.
 */

import { resolveLocale } from './locales.js';
import { kindWords } from './locales_control.js';
import { listPoses, previewUrl, thumbSize } from './pose_library.js';
import { aiWindow } from './ui_ai_connect.js';
import { icon } from './ui_ai_icons.js';
import { coverOf } from './ui_control_tabs.js';
import { button, el } from './ui_dom.js';
import { listedPose, posePicture } from './ui_pose_drawing.js';
import { askDraft, draftEmpty } from './ui_draft_empty.js';
import { createViewScope } from './ui_lifecycle.js';
import { poseImport } from './ui_pose_import.js';

const t = kindWords(() => 'draft');

export const draftName = item => item.title?.[resolveLocale()] || item.title?.en || item.title?.zh || '';
export const draftPicture = item => previewUrl(item.id, ...thumbSize(item.aspect)) + (item.revision ? `&rev=${item.revision}` : '');

/** One of the control library as a card to press, a skeleton drawn, the others as a picture. */
export function controlCard(item, take) {
    const card = button('anomalous-draft-pick-card', '', take);
    const frame = el('span', 'anomalous-draft-pick-frame');
    frame.classList.toggle('is-veiled', coverOf(item) === 'blur');
    if (item.figure) frame.append(posePicture(listedPose(item), { close: true }));
    else frame.append(Object.assign(el('img'), { alt: '', loading: 'lazy', decoding: 'async', src: draftPicture(item) }));
    card.append(frame, el('span', 'anomalous-draft-pick-name', draftName(item)));
    card.title = draftName(item);
    return card;
}

/** `onPick(draft)` with the one taken ({id, title, aspect, …}); `onPose()`: a pose instead, from the library; `leave()`: what
 * stands over an AI's task closes. */
export function pickDraft(owner, { onPick, onPose, leave }) {
    const scope = createViewScope();
    const body = el('div', 'anomalous-draft-pick');
    body.tabIndex = -1;
    const close = aiWindow(t('draftPickTitle'), body, () => scope.dispose());
    const importer = poseImport(body, scope, { kind: () => 'draft', t, saved: item => void load(item.id) });
    const away = () => { close(); leave?.(); };
    const more = el('div', 'anomalous-draft-pick-more');
    for (const [name, iconName, run] of [['file', 'image', () => importer.open()], ['ai', 'sparkle', () => askDraft(owner, away)], ['pose', 'figure', () => { close(); onPose(); }]]) {
        const node = button('anomalous-draw-small', '', run);
        node.append(icon(iconName, 16), el('span', '', t(`draftStart_${name}`)));
        node.dataset.start = name;
        more.append(node);
    }
    const grid = el('div', 'anomalous-draft-pick-grid');
    body.append(more, grid);

    function take(item) {
        close();
        onPick(item);
    }

    /** Draws the drafts there are; one just brought in (`fresh`, its id) is taken at once. */
    async function load(fresh = '') {
        let items;
        try {
            ({ items } = await listPoses(scope.signal, 'draft'));
        } catch (error) {
            if (!scope.signal.aborted) grid.replaceChildren(el('p', 'anomalous-draft-pick-say', t('poseLoadFailed', { error: error.message })));
            return;
        }
        const brought = items.find(item => item.id === fresh);
        if (brought) return take(brought);
        const shown = items.filter(item => coverOf(item) !== 'hide');
        for (const node of more.children) node.hidden = !items.length && node.dataset.start !== 'pose'; // the start below has the others
        if (!items.length) return grid.replaceChildren(draftEmpty({ owner, leave: away, onImport: () => importer.open(), onScene: () => void load(), then: t('draftPickThen') }));
        grid.replaceChildren(...shown.map(item => controlCard(item, () => take(item))));
    }
    void load();
    return close;
}
