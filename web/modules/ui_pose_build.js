/**
 * The Build row of the pose editor: the builds to press, a slider for each part of one (pose_build.js), for everybody or one
 * person, and whether AMB's own poses come in it from now on. That choice is this computer's: `inOwnBuild`
 * dresses what the library lists and opens; a pose of the user's own stays as it was saved. Saying it anew puts
 * "amb-pose-build" on the document.
 */
import { BUILDS, LIMITS, buildName, buildOf, inBuild, sameBuild } from './pose_build.js';
import { ratio } from './pose_geometry.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { el } from './ui_dom.js';

const KEPT = 'anomalous_pose_build';
const between = (n, [low, high]) => typeof n === 'number' && n >= low && n <= high;

/** How people stood before they got another build, by their joints since: from there again, so nothing adds up and "as drawn" is exact. */
const before = new Map();
const keyOf = pose => JSON.stringify([pose.people, pose.build || null, ratio(pose)]);
function rebuilt(pose, builds) {
    const key = keyOf(pose), base = before.get(key) || { people: pose.people, build: pose.build }, made = inBuild({ ...pose, ...base }, builds);
    // The ones in use are the last to go.
    for (const known of [key, keyOf(made)]) { before.delete(known); before.set(known, base); }
    while (before.size > 120) before.delete(before.keys().next().value);
    return made;
}

/** The build AMB's own poses come in; BUILDS.own when none was chosen. */
function keptBuild() {
    let build = null;
    try { build = JSON.parse(localStorage.getItem(KEPT)); } catch { /* not ours: none */ }
    if (build) build = { ...BUILDS.own, ...build }; // kept before there were heads and sizes
    return build && Object.entries(LIMITS).every(([key, limits]) => between(build[key], limits)) ? build : BUILDS.own;
}

/** Pose `id` ({people, …}) as it comes from the library: AMB's own in the build chosen for them. */
export function inOwnBuild(id, pose) {
    const build = keptBuild();
    return pose.people && !id.includes(':') && !sameBuild(build, BUILDS.own) ? rebuilt(pose, pose.people.map(() => build)) : pose;
}
/** Whether pose `id` comes in another build than it was drawn in. */
export const isDressed = id => !id.includes(':') && !sameBuild(keptBuild(), BUILDS.own);

/** `tool`: the editor's button maker; `stage`: ui_pose_stage's api; `change(edit)`; `act()` after a press. */
export function buildRow({ t, tool, stage, change, act }) {
    const row = el('div', 'anomalous-pose-editor-hide is-build');
    const who = el('select', 'anomalous-pose-select');
    who.setAttribute('aria-label', t('poseBuildWho'));
    let pose = null;
    const people = () => who.hidden || !who.value ? pose.people.map((_, i) => i) : [Number(who.value)];
    const now = () => buildOf(pose, people()[0]);
    /** `pose` with `wish` ({leg, …}, or some of it) for the people chosen here. */
    const dressed = wish => rebuilt(pose, pose.people.map((_, i) => ({ ...buildOf(pose, i), ...(people().includes(i) ? wish : {}) })));
    const wear = wish => change(p => {
        const next = dressed(wish);
        p.people = next.people;
        if (next.build) p.build = next.build;
        else delete p.build;
    });

    const types = el('div', 'anomalous-pose-people');
    types.setAttribute('role', 'group');
    types.setAttribute('aria-label', t('poseBuild'));
    const buttons = Object.entries(BUILDS).map(([name, build]) => {
        const node = tool('anomalous-pose-tool', '', t('poseBuild_' + name), () => { wear(build); act(); });
        types.append(node);
        return [name, node];
    });
    const sliders = Object.entries(LIMITS).map(([key, [min, max]]) => {
        const label = el('label', 'anomalous-pose-slider'), input = el('input'), value = el('output', 'anomalous-pose-slider-value');
        Object.assign(input, { type: 'range', min: String(min), max: String(max), step: '.01' });
        const say = n => { value.textContent = Math.round(n * 100) + '%'; };
        input.oninput = () => { say(input.value); stage.draw(dressed({ [key]: Number(input.value) })); };
        input.onchange = () => wear({ [key]: Number(input.value) });
        label.append(el('span', '', t('poseBuild_' + key)), input, value);
        return { label, draw() {
            input.value = String(now()[key]);
            say(now()[key]);
            label.hidden = (key === 'leg' || key === 'size') && !people().some(i => pose.people[i][9] || pose.people[i][12]); // half a figure
        } };
    });
    const keep = tool('anomalous-pose-tool', 'check', t('poseBuildKeep'), () => {
        const build = sameBuild(now(), keptBuild()) ? BUILDS.own : { ...now() };
        const none = sameBuild(build, BUILDS.own);
        if (none) localStorage.removeItem(KEPT);
        else localStorage.setItem(KEPT, JSON.stringify(build));
        document.dispatchEvent(new CustomEvent('amb-pose-build'));
        showWorkbenchToast(t(none ? 'poseBuildDropped' : 'poseBuildKept'));
        act();
    });
    keep.title = t('poseBuildKeepTip');
    keep.classList.add('anomalous-pose-build-keep');
    who.onchange = () => draw(pose);
    row.append(who, types, ...sliders.map(({ label }) => label), keep);

    function draw(next) {
        pose = next;
        if (!pose.people) return;
        const count = pose.people.length, kept = keptBuild();
        if (who.length !== count + 1) who.replaceChildren(new Option(t('poseBuildAll'), ''), ...pose.people.map((_, i) => new Option(t('posePerson', { n: i + 1 }), String(i))));
        who.hidden = count < 2;
        const name = people().every(i => sameBuild(buildOf(pose, i), now())) ? buildName(now()) : null;
        for (const [key, node] of buttons) node.setAttribute('aria-pressed', String(key === name));
        for (const slider of sliders) slider.draw();
        keep.hidden = sameBuild(now(), BUILDS.own) && sameBuild(kept, BUILDS.own);
        keep.setAttribute('aria-pressed', String(sameBuild(now(), kept)));
    }
    return { row, draw };
}
