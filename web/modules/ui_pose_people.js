/**
 * The People row of the pose editor: a chip per person to choose one, Add and Delete. The chosen one's box on the stage
 * moves and scales it (ui_pose_stage.js, pose_people.js); every act is one step of the editor's undo.
 */
import { addPerson, removePerson } from './pose_people.js';
import { MAX_PEOPLE } from './pose_exchange.js';

/** `tool`: the editor's button maker; `stage`: ui_pose_stage's api; `change(edit)`; `act()` after a press, so the
 * keys go to the stage (arrows, undo), never to a button that just went out of use. */
export function peopleRow({ t, tool, stage, change, act }) {
    const row = document.createElement('div');
    row.className = 'anomalous-pose-editor-hide is-people';
    const chips = document.createElement('div');
    chips.className = 'anomalous-pose-people';
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', t('posePeople'));
    const add = tool('anomalous-pose-tool', 'plus', t('poseAddPerson'), () => {
        change(p => stage.select(addPerson(p, stage.person())));
        act();
    });
    const remove = tool('anomalous-pose-tool', 'trash', t('poseDeletePerson'), () => {
        change(p => {
            removePerson(p, stage.person());
            stage.select(Math.max(0, stage.person() - 1));
        });
        act();
    });
    const hint = document.createElement('span');
    hint.className = 'anomalous-pose-editor-hide-hint';
    hint.textContent = t('posePeopleHint');
    row.append(chips, add, remove, hint);
    return {
        row,
        draw(pose) {
            const count = pose.people?.length || 0;
            while (chips.childElementCount > count) chips.lastElementChild.remove();
            while (chips.childElementCount < count) {
                const n = chips.childElementCount;
                chips.append(tool('anomalous-pose-tool', '', t('posePerson', { n: n + 1 }), () => { stage.select(n); act(); }));
            }
            [...chips.children].forEach((chip, i) => chip.setAttribute('aria-pressed', String(i === stage.person())));
            add.disabled = count >= MAX_PEOPLE;
            add.title = t(add.disabled ? 'posePeopleFull' : 'poseAddPerson');
            remove.disabled = count < 2;
        },
    };
}
