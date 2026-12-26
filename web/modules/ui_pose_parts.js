/**
 * The parts of the body beside the pose editor's stage: a press chooses all of a part's joints, to move, turn and size them
 * as one (ui_pose_stage.js); Shift adds a part or takes it away. Left and right are the picture's, and pointing at a
 * part shows it on the figure.
 */
import { partsOf } from './pose_body.js';
import { button, el } from './ui_dom.js';

const NAMES = ['body', 'head', 'upper', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'];

/** `stage`: ui_pose_stage's api; `act()` after a press: the keys go to the stage. */
export function partsColumn({ t, stage, act }) {
    const root = el('div', 'anomalous-pose-parts');
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', t('poseParts'));
    let parts = partsOf([]);
    const buttons = NAMES.map(name => {
        const node = button('anomalous-pose-part', t('posePart_' + name), event => { stage.choose(parts[name], event.shiftKey); act(); });
        node.title = t('posePartTip');
        node.onpointerenter = () => stage.point(parts[name]);
        node.onpointerleave = () => stage.point(null);
        return node;
    });
    root.append(...buttons);
    return {
        root,
        draw(pose) {
            const person = pose.people?.[stage.person()], chosen = stage.chosen();
            if (!person) return;
            parts = partsOf(person, pose.view.flip);
            root.style.setProperty('--amb-pose-ratio', String(pose.view.width / pose.view.height)); // to stand beside the picture
            const full = name => parts[name].filter(joint => person[joint]).length > 1 && parts[name].every(joint => !person[joint] || chosen.has(joint));
            // The largest part that is all chosen speaks for the ones in it.
            const around = full('body') ? 'body' : full('upper') ? 'upper' : null;
            NAMES.forEach((name, i) => {
                buttons[i].disabled = parts[name].filter(joint => person[joint]).length < 2;
                const within = around && name !== around && parts[name].every(joint => parts[around].includes(joint));
                buttons[i].setAttribute('aria-pressed', String(full(name) && !within));
            });
        },
    };
}
