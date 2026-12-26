/**
 * Local, pointer-captured SVG editing of a pose. A gesture edits one snapshot, even across many pointer moves. What is chosen is
 * joints of one person: one, pulled as a body moves (pose_body.js); several, picked with Shift or as a part
 * (ui_pose_parts.js), moved, turned and sized in their box (ui_pose_group.js); with People on always the whole figure.
 */
import { clamp, frame, ratio, toggleHidden } from './pose_geometry.js';
import { moveJoints, partsOf, pivotOf, sizeJoints, turnJoints } from './pose_body.js';
import { inPicture, personAt, pulled } from './pose_people.js';
import { previewUrl, previewSize } from './pose_library.js';
import { drawBodies, drawPerson, svg } from './ui_pose_drawing.js';
import { drawGroup, groupShape, handleAt, inShape, turnedShape } from './ui_pose_group.js';
import { translate as t } from './locales.js';

const EVERY = new Set(partsOf([]).body);
const NEAR = 13, NEAR_TOUCH = 20, STILL = 3; // pixels: to a joint, to one by finger, and what is still a press, not a drag

/** A still copy of the stage: the figure alone, at Fit, without the picture under it or the box around what is chosen. */
export function stageCopy(stage, className) {
    const copy = stage.cloneNode(true);
    copy.className = className;
    for (const name of ['tabindex', 'title']) copy.removeAttribute(name);
    copy.style.removeProperty('transform');
    copy.style.setProperty('--amb-pose-zoom', '1');
    copy.setAttribute('aria-hidden', 'true');
    copy.querySelectorAll('.anomalous-pose-trace, .anomalous-pose-group-box').forEach(node => node.remove());
    return copy;
}

/** `readOnly`: a picture only (the preview), without focus, gestures or keys. `onDraw(pose)`: after every drawing.
 * `onChoose()`: other joints are chosen. `fixed()`: the pose keeps its own frame, for the picture under it to fit. */
export function poseStage(stage, change, { readOnly = false, onDraw = () => {}, onChoose = () => {}, fixed = () => false } = {}) {
    const layer = svg('svg', {role:'img', 'aria-label':t('poseDragHint')});
    const image = document.createElement('img');
    image.className = 'anomalous-pose-stage-img';
    image.draggable = false;
    let current, hiding = false, people = false, free = false, active = 0, grab = null;
    let chosen = new Set();
    const held = () => people ? EVERY : chosen;
    const pixel = () => current.view.height / (stage.offsetHeight || 600);

    /** The dots that stand out: the one under the pointer or a part pointed at (`over`), else what is chosen. */
    function mark(over = null) {
        const on = over ? new Set(over.joints) : chosen, person = over ? over.person : active;
        for (const dot of layer.querySelectorAll('[data-joint]'))
            dot.classList.toggle('is-target', Number(dot.dataset.person) === person && on.has(Number(dot.dataset.joint)));
        stage.classList.toggle('is-over-joint', Boolean(over?.at));
        stage.classList.toggle('is-grabbing', Boolean(grab));
    }

    function draw(pose, shape = null) {
        current = pose;
        const { width, height, flip } = pose.view;
        stage.style.setProperty('--amb-pose-ratio', String(width / height));
        const box = frame(pose);
        if (!pose.people) {
            const url = previewUrl(pose.id, ...previewSize(width, height, 512), flip);
            if (image.getAttribute('src') !== url) image.src = url;
            Object.assign(image.style, { width: pose.view.scale * 100 + '%', height: pose.view.scale * 100 + '%',
                left: (pose.view.offset_x + (1-pose.view.scale)/2)*100+'%',
                top: (pose.view.offset_y + (1-pose.view.scale)/2)*100+'%' });
            if (!stage.contains(image)) stage.replaceChildren(image);
            return;
        }
        if (!stage.contains(layer)) stage.replaceChildren(layer);
        layer.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
        layer.replaceChildren();
        drawBodies(layer, pose, box);
        pose.people.forEach((_, i) => drawPerson(layer, pose, i, box, i === active));
        const round = shape || shapeNow();
        if (round) drawGroup(layer, round, pixel());
        mark();
        onDraw(pose);
    }

    /** The box round what is chosen; none round a single joint. */
    function shapeNow() {
        const person = !hiding && current.people?.[active], own = held();
        if (!person || own.size < 2) return null;
        return groupShape(person, own, frame(current), current.view, pivotOf(person, own, ratio(current), free), pixel());
    }

    function choose(joints, person = active) {
        active = person;
        chosen = new Set([...joints].filter(i => current?.people?.[person]?.[i]));
        onChoose();
    }

    /** The joint a press falls on, and how far off it is. */
    function closest(event, at = spot(event)) {
        if (!current?.people) return null;
        let best = event.pointerType === 'touch' ? NEAR_TOUCH : NEAR, result = null;
        current.people.forEach((person, n) => person.forEach((point, i) => {
            const d = point ? at.near(point) : Infinity;
            if (d < best || (d === best && result && n === active)) {
                best = d;
                result = {index:i, person:n, far:d};
            }
        }));
        return result;
    }

    /** Where an event is: in the picture, in the pose's frame, and how far on screen from a point of either. */
    function spot(event, { pose = current, rect = stage.getBoundingClientRect() } = {}) {
        const box = frame(pose), { width, height } = pose.view;
        const x = (event.clientX - rect.left) / rect.width, y = (event.clientY - rect.top) / rect.height;
        const off = ([a, b]) => Math.hypot((a / width - x) * rect.width, (b / height - y) * rect.height);
        const view = [x * width, y * height];
        return { view, at: box.unproject(view), near: point => off(box.project(point)), off };
    }

    /** A copy of `pose` with `edit` made to it. */
    function edited(pose, edit) {
        if (!fixed()) return inPicture(pose, edit);
        const next = structuredClone(pose);
        edit(next);
        return next;
    }

    /** `pose` with `joints` moved by (`dx`, `dy`) of the picture; without any, the framing moves instead. */
    function shift(pose, joints, dx, dy, joint = null) {
        if (!joints.size) return { ...pose, view: { ...pose.view, offset_x: clamp(pose.view.offset_x + dx, -.5, .5), offset_y: clamp(pose.view.offset_y + dy, -.3, .3) } };
        return edited(pose, next => {
            const box = frame(next), by = [(next.view.flip ? -dx : dx) * next.view.width / box.w, dy * next.view.height / box.h];
            next.people[active] = moveJoints(next.people[active], joints, by, ratio(next), { held: joint, free });
        });
    }

    const api = {
        draw, person: () => active, chosen: () => chosen,
        select(n) { choose([], n); },
        /** The joints of a part, or (`more`) those as well, or no longer when they all are already. */
        choose(joints, more = false) {
            const own = joints.filter(i => current.people[active][i]), has = own.every(i => chosen.has(i));
            choose(!more ? own : has ? [...chosen].filter(i => !own.includes(i)) : [...chosen, ...own]);
            draw(current);
        },
        /** Show which joints a part is, without choosing them. */
        point(joints) { mark(joints && { person: active, joints }); },
        reset() { grab = null; hiding = people = false; choose([], 0); mark(); },
        peopleMode(on) {
            if (on !== people) choose([]);
            people = on;
            stage.classList.toggle('is-people', people);
        },
        freeMode(on) { free = on; },
        hideMode(on) {
            if (on !== hiding) choose([]);
            hiding = on;
            stage.classList.toggle('is-hiding', hiding);
        },
    };
    if (readOnly) {
        stage.classList.add('is-still');
        return api;
    }
    stage.tabIndex = 0;
    stage.title = t('poseNudge');
    stage.onpointerdown = event => {
        if (grab || event.button !== 0 || !current) return;
        event.preventDefault();
        stage.focus({preventScroll:true});
        const at = spot(event), shape = shapeNow();
        const take = what => {
            stage.setPointerCapture(event.pointerId);
            grab = {id:event.pointerId, x:event.clientX, y:event.clientY, from:at.view, pose:current, rect:stage.getBoundingClientRect(), shape, ...what};
            draw(current);
        };
        if (!current.people) return take({ view:true });
        const hit = closest(event, at), handle = shape && handleAt(shape, at.off, hit ? hit.far : Infinity);
        if (handle !== null) return take({ handle });
        if (people) {
            const person = personAt(current, active, at.at, at.near);
            if (person === null) return take({ view:true });
            choose([], person);
            return take({});
        }
        if (hit && (hiding || current.hidden[hit.person].includes(hit.index))) {
            choose([], hit.person);
            change(p => toggleHidden(p, active, [hit.index]));
            return;
        }
        if (hiding) return;
        if (event.shiftKey) {
            if (!hit) return take({ band:true, had:[...chosen] });
            choose(hit.person !== active ? [hit.index] : chosen.has(hit.index) ? [...chosen].filter(i => i !== hit.index) : [...chosen, hit.index], hit.person);
            return draw(current);
        }
        if (hit && !(hit.person === active && chosen.has(hit.index))) choose([hit.index], hit.person);
        if (hit) return take({ joint:hit.index });
        take(shape && inShape(shape, at.view) ? {} : { view:true });
    };
    /** Shift dragged over the picture: the joints of the person with most of them in the band, with those chosen before. */
    function band(event) {
        const { from, had, pose } = grab, to = spot(event, grab).view;
        const [left, right] = [from[0], to[0]].sort((a, b) => a - b), [top, bottom] = [from[1], to[1]].sort((a, b) => a - b);
        const box = frame(pose), caught = pose.people.map(person => person.flatMap((p, i) => {
            const [x, y] = p ? box.project(p) : [NaN, NaN];
            return x >= left && x <= right && y >= top && y <= bottom ? [i] : [];
        }));
        const most = caught.reduce((best, own, n) => own.length > caught[best].length ? n : best, active);
        choose(most === active ? [...had, ...caught[most]] : caught[most], most);
        draw(pose);
        layer.append(svg('rect', { class:'anomalous-pose-group-box is-band', x:left, y:top, width:right - left, height:bottom - top, 'vector-effect':'non-scaling-stroke' }));
    }
    function pull(event) {
        const { pose, handle, shape, from, rect } = grab, turning = handle === 'turn';
        if (handle === undefined) return draw(shift(pose, grab.view ? new Set() : held(), (event.clientX - grab.x) / rect.width, (event.clientY - grab.y) / rect.height, grab.joint));
        const to = spot(event, grab).view, [x, y] = shape.pivot, angle = Math.atan2(to[1] - y, to[0] - x) - Math.atan2(from[1] - y, from[0] - x);
        const next = edited(pose, p => {
            const own = p.people[active], aspect = ratio(p), box = frame(p);
            if (turning) return void (p.people[active] = turnJoints(own, held(), p.view.flip ? -angle : angle, aspect, free));
            const anchor = box.unproject(shape.corners[(handle + 2) % 4]);
            p.people[active] = sizeJoints(own, held(), pulled(anchor, box.unproject(from), box.unproject(to), aspect), anchor, aspect, free);
        });
        draw(next, turning ? turnedShape(shape, angle) : null);
    }
    stage.onpointermove = event => {
        if (!grab) {
            const hit = people ? null : closest(event);
            return mark(hit && { person: hit.person, joints: [hit.index], at: true });
        }
        if (grab.id !== event.pointerId) return;
        grab.moved ||= Math.hypot(event.clientX - grab.x, event.clientY - grab.y) > STILL;
        if (grab.moved) (grab.band ? band : pull)(event);
    };
    stage.onpointerleave = () => { if (!grab) mark(); };
    stage.onpointerup = event => {
        if (grab?.id !== event.pointerId) return;
        const { moved, view, band: picking, joint, pose } = grab;
        grab = null;
        // A press that went nowhere: on nothing it lets go, on one of several it takes that one alone.
        if (!moved && !picking && view) choose([]);
        else if (!moved && joint !== undefined) choose([joint]);
        if (!moved || picking) return draw(pose);
        change(p => Object.assign(p, current));
    };
    stage.onlostpointercapture = stage.onpointercancel = event => {
        if (grab?.id !== event.pointerId) return;
        const {pose} = grab;
        grab = null;
        draw(pose);
    };
    stage.onkeydown = event => {
        if (event.altKey || event.ctrlKey || event.metaKey || grab || hiding || !current) return;
        const direction = {ArrowUp:[0,-1], ArrowDown:[0,1], ArrowLeft:[-1,0], ArrowRight:[1,0]}[event.key];
        if (!direction) return;
        event.preventDefault();
        event.stopPropagation();
        const delta = event.shiftKey ? 10 : 1;
        const next = shift(current, held(), direction[0]*delta/current.view.width, direction[1]*delta/current.view.height);
        change(p => Object.assign(p, next));
    };
    return api;
}
