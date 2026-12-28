/**
 * Choosing something of the control library for a pose of a character (ui_cast_stage.js): skeletons, depth maps and drafts as
 * a grid in a window, a press takes one. It stays in the library; the pose only remembers which one.
 */

import { kindWords, translate as t } from './locales_control.js';
import { listPoses, previewUrl } from './pose_library.js';
import { aiWindow } from './ui_ai_connect.js';
import { castTabs, stillIn, writtenIn } from './ui_cast_tiles.js';
import { coverOf } from './ui_control_tabs.js';
import { button, el } from './ui_dom.js';
import { controlCard, draftName } from './ui_draft_pick.js';
import { createViewScope } from './ui_lifecycle.js';

const KINDS = ['pose', 'depth', 'draft'];
const SHOWN = 60; // cards drawn at once; a word finds the others

let last = 'pose'; // the kind looked at last

/** The picture of `control` ({ id, kind }) in `box`; `words` in its place when it is gone. */
export function controlPicture(box, { id }, words = '') {
    stillIn(box, previewUrl(id, 288, 384), words);
    box.classList.add('is-control');
}

/** What AMB's own ones say of a pose in English, words a model reads; the user's have one name in every language. */
const ownWords = ({ title }) => (title?.en && title.en !== title.zh ? title.en.toLowerCase() : '');

/** `onPick({ id, kind, name, words })` with the one taken. */
export function pickControl(owner, onPick) {
    const scope = createViewScope();
    const body = el('div', 'anomalous-draft-pick is-control');
    const close = aiWindow(t('controlPickTitle'), body, () => scope.dispose());
    const tabs = castTabs({ label: t('controlTabs'), tabs: KINDS.map(id => ({ id, label: t(`controlTab_${id}`) })), pick: load });
    const search = writtenIn(el('input', 'amb-cast-find'));
    Object.assign(search, { type: 'search', placeholder: t('controlPickSearch') });
    search.setAttribute('aria-label', search.placeholder);
    search.oninput = draw;
    const head = el('div', 'amb-cast-find-line');
    head.append(tabs.element, search);
    const grid = el('div', 'anomalous-draft-pick-grid');
    body.append(head, grid);
    let items = [];

    function draw() {
        const say = kindWords(() => last), wanted = search.value.trim().toLowerCase();
        const found = items.filter(item => coverOf(item) !== 'hide' && Object.values(item.title || {}).join(' ').toLowerCase().includes(wanted));
        const more = found.length - SHOWN;
        const library = button('anomalous-draw-small', t('controlPickLibrary'), () => {
            close();
            owner.controlWish = { id: last === 'pose' ? 'pose' : `${last}:` };
            owner.goTo('poses');
        });
        grid.replaceChildren(...found.slice(0, SHOWN).map(item => controlCard(item, () => {
            close();
            onPick({ id: item.id, kind: last, name: draftName(item), words: ownWords(item) });
        })), ...(found.length ? [] : [el('p', 'anomalous-draft-pick-say', items.length ? say('poseNoResults') : t('controlPickNone')), library]),
        ...(more > 0 ? [el('p', 'anomalous-draft-pick-say', t('controlPickMore', { count: more }))] : []));
    }

    async function load(kind) {
        last = kind;
        tabs.show(kind);
        grid.replaceChildren(el('p', 'anomalous-draft-pick-say', kindWords(() => kind)('poseLoading')));
        let read;
        try {
            read = await listPoses(scope.signal, kind);
        } catch (error) {
            if (!scope.signal.aborted && last === kind) grid.replaceChildren(el('p', 'anomalous-draft-pick-say', kindWords(() => kind)('poseLoadFailed', { error: error.message })));
            return;
        }
        if (scope.signal.aborted || last !== kind) return;
        ({ items } = read);
        draw();
    }
    void load(last);
}
