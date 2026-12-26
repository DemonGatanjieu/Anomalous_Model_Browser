/**
 * The picture under the figure while a pose is edited: the one it was read from, or one the user picks to pose after.
 * It only lies in the editor's stage: never in the pose, its file, its export or anything rendered (control_photos.js
 * keeps it in the page's memory). A read picture fills the pose's own frame and goes wherever that goes; a picked one
 * stays still over the whole output, for the figure to be moved onto it.
 */
import { frame } from './pose_geometry.js';
import { photoOf, rememberPhoto } from './control_photos.js';
import { isPicture } from './control_outputs.js';

/** `onChange()` after the picture, its strength or its being shown changed; `say(text, tone)`. */
export function poseTrace(stage, { t, tool, onChange, say }) {
    const photo = document.createElement('img');
    photo.className = 'anomalous-pose-trace';
    photo.alt = '';
    photo.draggable = false;
    let id = null, entry = null, shown = true, strength = .5;
    photo.onerror = () => {
        if (!entry) return;
        entry = null;
        onChange();
    };

    const row = document.createElement('div');
    row.className = 'anomalous-pose-editor-hide is-trace';
    const show = tool('anomalous-pose-tool', 'eye', t('poseTraceShow'), () => { shown = !shown; onChange(); });
    const file = document.createElement('input');
    Object.assign(file, { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/bmp', hidden: true, className: 'anomalous-pose-trace-file' });
    const pick = tool('anomalous-pose-tool', 'image', t('poseTracePick'), () => file.click());
    file.onchange = () => {
        const [chosen] = file.files;
        file.value = '';
        if (!chosen) return;
        if (!isPicture(chosen.name)) return say(t('extractBadFile'), 'bad');
        rememberPhoto(id, URL.createObjectURL(chosen), { still: true });
        entry = photoOf(id);
        shown = true;
        onChange();
    };
    const label = document.createElement('label');
    label.className = 'anomalous-pose-slider';
    const word = document.createElement('span');
    word.textContent = t('poseTraceStrength');
    const slider = document.createElement('input');
    Object.assign(slider, { type: 'range', min: '.1', max: '1', step: '.05', value: String(strength) });
    slider.oninput = () => { strength = Number(slider.value); photo.style.opacity = String(strength); };
    label.append(word, slider);
    const hint = document.createElement('span');
    hint.className = 'anomalous-pose-editor-hide-hint';
    hint.textContent = t('poseTraceHint');
    row.append(show, label, pick, file, hint);

    return {
        row,
        /** Another pose is open. `covered`: its picture is one the user hides or blurs, so it waits to be asked for. */
        open(pose, covered) {
            id = pose.id;
            entry = photoOf(id);
            shown = !covered;
        },
        /** The open pose goes by another id now that it is saved. */
        renamed(next) {
            id = next;
            entry = photoOf(id);
        },
        /** Whether a picture lies here that fits the pose's own frame. */
        fits: () => Boolean(entry && !entry.still),
        /** With every drawing of the stage, gestures included. */
        place(pose) {
            if (!entry || !shown || !pose.people) return photo.remove();
            if (photo.getAttribute('src') !== entry.url) photo.src = entry.url;
            const { width, height, flip } = pose.view;
            const box = entry.still ? { x: 0, y: 0, w: width, h: height } : frame(pose);
            Object.assign(photo.style, { left: box.x / width * 100 + '%', top: box.y / height * 100 + '%',
                width: box.w / width * 100 + '%', height: box.h / height * 100 + '%', opacity: String(strength),
                objectFit: entry.still ? 'contain' : 'fill', transform: flip && !entry.still ? 'scaleX(-1)' : '' });
            if (photo.parentNode !== stage) stage.prepend(photo);
        },
        drawRow() {
            show.hidden = label.hidden = !entry;
            show.setAttribute('aria-pressed', String(shown));
            const name = t(entry ? 'poseTraceChange' : 'poseTracePick');
            pick.setAttribute('aria-label', name);
            pick.title = name;
            pick.querySelector('.anomalous-pose-tool-word').textContent = name;
        },
    };
}
