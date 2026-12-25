/**
 * The drafts tab of the control library with nothing in it yet: what a draft is for, in two small drawings and a line, and
 * the three ways to a first one, a card each: the AI draws it from what the user says (a task, ui_ai_handoff.js), a file of
 * the user's own, or a 3D shot (ui_stage_connect.js).
 */
import { translate as t } from './locales_control.js';
import { startTask } from './ui_ai_handoff.js';
import { icon } from './ui_ai_icons.js';
import { anomalousPrompt } from './ui_dialog.js';
import { button, el } from './ui_dom.js';
import { openStageConnect } from './ui_stage_connect.js';
import { wayPictures } from './ui_way_pictures.js';

/** Asks what the draft should show and makes it a task for the AI. */
export async function askDraft(owner, leave) {
    const what = await anomalousPrompt(t('draftAiAsk'), '', t('draftStart_ai'), { maxLength: 300 });
    // The task's name may be cut short; its first message has the whole wish.
    if (what) await startTask(owner, { title: t('draftAiTask', { what }), note: t('draftAiWords', { what }) }, leave);
}

/** `leave()`: closes a window that would stand over the AI's task; `onImport()`: choose a file; `onScene()`: a 3D scene came; `then`: what to
 * do once there is one. */
export function draftEmpty({ owner, leave, onImport, onScene, then = t('draftEmptyThen', { go: t('poseUseGo_draft') }) }) {
    const starts = el('div', 'anomalous-draft-starts');
    for (const [name, iconName, run] of [['ai', 'sparkle', () => askDraft(owner, leave)], ['file', 'image', onImport], ['stage', 'clapper', () => openStageConnect(onScene)]]) {
        const card = button('anomalous-draft-start', undefined, run);
        card.dataset.start = name;
        const words = el('span', 'anomalous-draft-start-words');
        words.append(el('strong', '', t('draftStart_' + name)), el('span', '', t('draftStartWhat_' + name)));
        card.append(icon(iconName, 20), words);
        starts.append(card);
    }
    const what = el('div', 'anomalous-draft-empty-words');
    what.append(el('h3', '', t('draftEmptyTitle')), el('p', '', t('draftEmptyWhat')));
    const intro = el('div', 'anomalous-draft-empty-intro');
    intro.append(wayPictures('draft_finish', [t('draftEmptyStep_draft'), t('draftEmptyStep_picture')], t('aiBlocksSketch')), what);
    const root = el('div', 'anomalous-draft-empty');
    root.append(intro, starts, el('p', 'anomalous-draft-empty-then', then));
    return root;
}
