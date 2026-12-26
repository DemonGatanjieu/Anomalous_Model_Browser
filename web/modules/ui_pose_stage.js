/** Local, pointer-captured SVG editing. A gesture edits one snapshot, even across many pointer moves. With People on,
 * gestures take whole figures (pose_people.js); a joint moves as a body does (pose_body.js), or alone with Pull freely on. */
import { clamp, frame, limbs, movePoint, ratio, swap, toggleHidden } from './pose_geometry.js';
import { moveBody } from './pose_body.js';
import { bounds, corners, dragPerson, movePerson, personAt } from './pose_people.js';
import { previewUrl, previewSize } from './pose_library.js';
import { translate as t } from './locales.js';

const svg = (name, attrs = {}) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
};
const color = (index, light = 50) => 'hsl(' + index * 20 + ' 100% ' + light + '%)';
/** A thickness that stays its size on screen while the editor's view is zoomed (ui_pose_view.js). */
const steady = (property, length) => property + ': calc(' + length + 'px / var(--amb-pose-zoom, 1))';

function figure(layer, pose, person, box, active) {
    const flip = pose.view.flip;
    const points = pose.people[person].map(p => p && box.project(p));
    const hidden = new Set(pose.hidden[person]);
    const r = Math.max(1, Math.min(box.w, box.h) / 105);
    limbs.forEach(([from, to], i) => {
        const a = flip ? swap[from] : from, b = flip ? swap[to] : to;
        if (!points[a] || !points[b] || hidden.has(a) || hidden.has(b)) return;
        const [x, y] = points[a], [u, v] = points[b];
        const angle = Math.atan2(v-y, u-x) * 180 / Math.PI;
        layer.append(svg('ellipse', { rx: Math.hypot(u-x, v-y)/2, ry: r, style: steady('ry', r), fill: color(i, 30),
            transform: 'translate(' + (x+u)/2 + ' ' + (y+v)/2 + ') rotate(' + angle + ')' }));
    });
    points.forEach((p, i) => {
        if (!p) return;
        const size = Math.max(r, pose.view.height / 110);
        const dot = svg('circle', { cx:p[0], cy:p[1], r:size, style:steady('r', size),
            'data-joint':i, 'data-person':person, fill:color(flip ? swap[i] : i),
            stroke:active ? 'white' : '#888', 'stroke-width':0.9, 'vector-effect':'non-scaling-stroke',
            opacity:hidden.has(i) ? .24 : 1 });
        layer.append(dot);
    });
}

/** The chosen person's box with its four corners, drawn over the figures. */
function personBox(layer, pose, person, box) {
    const points = corners(bounds(pose.people[person])).map(box.project);
    const group = svg('g', { class: 'anomalous-pose-person-box' });
    group.append(svg('polygon', { points: points.map(p => p.join(',')).join(' '), 'vector-effect': 'non-scaling-stroke' }));
    const size = pose.view.height / 85;
    for (const [x, y] of points) group.append(svg('circle', { cx: x, cy: y, r: size, style: steady('r', size), 'vector-effect': 'non-scaling-stroke' }));
    layer.append(group);
}

/** A still copy of the stage: the figure alone, at Fit, without the picture under it or the box around a person. */
export function stageCopy(stage, className) {
    const copy = stage.cloneNode(true);
    copy.className = className;
    for (const name of ['tabindex', 'title']) copy.removeAttribute(name);
    copy.style.removeProperty('transform');
    copy.style.setProperty('--amb-pose-zoom', '1');
    copy.setAttribute('aria-hidden', 'true');
    copy.querySelectorAll('.anomalous-pose-trace, .anomalous-pose-person-box').forEach(node => node.remove());
    return copy;
}

/** `readOnly`: a picture only (the preview), without focus, gestures or keys. `onDraw(pose)`: after every drawing. */
export function poseStage(stage, change, { readOnly = false, onDraw = () => {} } = {}) {
    const layer = svg('svg', {role:'img', 'aria-label':t('poseDragHint')});
    const image = document.createElement('img');
    image.className = 'anomalous-pose-stage-img';
    image.draggable = false;
    let current, hiding = false, people = false, free = false, active = 0, grab = null;

    let selected = null;
    function highlight(hit) {
        const dot = hit && layer.querySelector('[data-person="' + hit.person + '"][data-joint="' + hit.index + '"]');
        const previous = layer.querySelector('.is-target');
        if (previous !== dot) {
            previous?.classList.remove('is-target');
            dot?.classList.add('is-target');
        }
        stage.classList.toggle('is-over-joint', Boolean(dot));
        stage.classList.toggle('is-grabbing', Boolean(grab));
    }

    function draw(pose) {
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
        pose.people.forEach((_, i) => figure(layer, pose, i, box, i === active));
        if (people && pose.people[active]) personBox(layer, pose, active, box);
        highlight(selected);
        onDraw(pose);
    }

    function closest(event) {
        if (!current?.people) return null;
        const rect = stage.getBoundingClientRect();
        const box = frame(current);
        let best = event.pointerType === 'touch' ? 20 : 13, result = null;
        current.people.forEach((person, n) => person.forEach((point, i) => {
            if (!point) return;
            const [x,y] = box.project(point);
            const d = Math.hypot(event.clientX - rect.left - x * rect.width / current.view.width,
                event.clientY - rect.top - y * rect.height / current.view.height);
            if (d < best || (d === best && result && n === active)) {
                best = d;
                result = {index:i, person:n};
            }
        }));
        return result;
    }

    /** Where an event is in the pose's frame, and how far a frame point is from it on screen. */
    function spot(event, rect = stage.getBoundingClientRect()) {
        const box = frame(current), { width, height } = current.view;
        const x = (event.clientX - rect.left) / rect.width, y = (event.clientY - rect.top) / rect.height;
        return { at: box.unproject([x * width, y * height]), near: point => {
            const [a, b] = box.project(point);
            return Math.hypot((a / width - x) * rect.width, (b / height - y) * rect.height);
        } };
    }

    function shift(pose, hit, dx, dy) {
        if (!hit) {
            pose.view.offset_x = clamp(pose.view.offset_x + dx, -.5, .5);
            pose.view.offset_y = clamp(pose.view.offset_y + dy, -.3, .3);
            return;
        }
        const box = frame(pose);
        const person = pose.people[hit.person];
        const [u,v] = box.project(person[hit.index]);
        const target = box.unproject([u + dx * pose.view.width, v + dy * pose.view.height]);
        pose.people[hit.person] = (free ? movePoint : moveBody)(person, hit.index, target, ratio(pose));
    }

    const api = {
        draw, person: () => active,
        select(n) { active = n; selected = null; },
        reset() { active = 0; grab = null; selected = null; hiding = people = false; highlight(null); },
        peopleMode(on) {
            if (on !== people) selected = null;
            people = on;
            stage.classList.toggle('is-people', people);
        },
        freeMode(on) { free = on; },
        hideMode(on) {
            if (on !== hiding) selected = null;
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
        if (people && current.people) {
            const { at, near } = spot(event);
            const part = personAt(current, active, at, near);
            if (part) active = part.person;
            stage.setPointerCapture(event.pointerId);
            grab = {id:event.pointerId, x:event.clientX, y:event.clientY, hit:null, part, at, pose:current, rect:stage.getBoundingClientRect()};
            return draw(current);
        }
        const hit = closest(event);
        if (hit) active = hit.person;
        selected = hit;
        if (hit && (hiding || current.hidden[active].includes(hit.index))) {
            selected = null;
            change(p => toggleHidden(p, active, [hit.index]));
            return;
        }
        if (hiding) return;
        stage.setPointerCapture(event.pointerId);
        grab = {id:event.pointerId, x:event.clientX, y:event.clientY, hit, pose:current, rect:stage.getBoundingClientRect()};
        highlight(hit);
    };
    stage.onpointermove = event => {
        if (!grab) return people ? undefined : highlight(closest(event));
        if (grab.id !== event.pointerId) return;
        const {pose, hit, rect, x, y} = grab;
        const next = structuredClone(pose);
        if (grab.part) next.people[grab.part.person] = dragPerson(pose, grab.part, grab.at, spot(event, rect).at);
        else shift(next, hit, (event.clientX-x)/rect.width, (event.clientY-y)/rect.height);
        draw(next);
    };
    stage.onpointerleave = () => { if (!grab) highlight(selected); };
    stage.onpointerup = event => {
        if (grab?.id !== event.pointerId) return;
        grab = null;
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
        const x = direction[0]*delta/current.view.width, y = direction[1]*delta/current.view.height;
        const box = frame(current);
        change(p => {
            if (people) p.people[active] = movePerson(p.people[active], (p.view.flip ? -x : x) * p.view.width / box.w, y * p.view.height / box.h);
            else shift(p, selected, x, y);
        });
    };
    return api;
}
