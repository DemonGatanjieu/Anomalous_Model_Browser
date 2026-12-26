/** Import a single BODY-18 frame. Only geometry and framing cross the library boundary. */
const ASPECT = { portrait:2/3, square:1, landscape:1.5 };
const BODY25 = [0,1,2,3,4,5,6,7,9,10,11,12,13,14,15,16,17,18];
const range = (n,a,b) => Number.isFinite(n) && n >= a && n <= b;
const check = (ok, reason = 'poseInvalidJson') => { if (!ok) throw new Error(reason); };
const dimension = n => Number.isInteger(n) && range(n,16,4096);
const pair = p => Array.isArray(p) && p.length === 2 && p.every(n => range(n,0,1));
/** A joint a detector puts a hair past the picture's edge counts as on the edge; further out it is not in the picture. */
const EDGE = .01;
const near = p => Array.isArray(p) && p.length === 2 && p.every(n => range(n,-EDGE,1+EDGE));
const onEdge = p => p.map(n => Math.min(1, Math.max(0, n)));
/** The most people one pose holds. */
export const MAX_PEOPLE = 8;
export const aspectFor = r => Object.keys(ASPECT).sort((a,b) =>
    Math.abs(Math.log(ASPECT[a]/r)) - Math.abs(Math.log(ASPECT[b]/r)))[0];

const PARTS = ['leg', 'shoulders', 'hips'], LATER = ['head', 'size'];
/** Each person's build (pose_build.js) or null; `LATER` came after the first ones were kept. */
function builds(raw, people) {
    check(Array.isArray(raw) && raw.length === people.length && raw.every(one => one === null || (typeof one === 'object' && PARTS.every(key => range(one[key],.5,2)) && LATER.every(key => one[key] === undefined || range(one[key],.5,2)))));
    return raw.map(one => one && Object.fromEntries([...PARTS, ...LATER].filter(key => one[key] !== undefined).map(key => [key, one[key]])));
}

/** Build a new draft, never copying identifiers, file paths, revision tokens, or arbitrary fields. */
export function portablePose(raw) {
    const {aspect = 'portrait', ratio, view = {}} = raw;
    const people = Array.isArray(raw.people) ? raw.people.map(points => Array.isArray(points) ? points.map(p => near(p) ? onEdge(p) : p) : points) : null;
    const {hidden = people?.map(() => [])} = raw;
    check(Array.isArray(people) && range(people.length,1,MAX_PEOPLE));
    check(Array.isArray(hidden) && hidden.length === people.length);
    check(typeof aspect === 'string' && Object.hasOwn(ASPECT,aspect));
    if (ratio !== undefined) check(range(ratio,1/16,16));
    people.forEach((points,i) => {
        check(Array.isArray(points) && points.length === 18 && points.every(p => p === null || pair(p)));
        check(Array.isArray(hidden[i]) && hidden[i].length <= 18 && hidden[i].every(j => Number.isInteger(j) && range(j,0,17)));
        check(points.some((p,j) => p && !hidden[i].includes(j)));
    });
    check(view && typeof view === 'object' && !Array.isArray(view));
    const frame = {};
    for (const [key, valid] of Object.entries({
        width:dimension, height:dimension, flip:n => typeof n === 'boolean',
        scale:n => range(n,.5,1.5), offset_x:n => range(n,-.5,.5), offset_y:n => range(n,-.3,.3),
    })) {
        if (!Object.hasOwn(view,key)) continue;
        check(valid(view[key]));
        frame[key] = view[key];
    }
    return {people, hidden, aspect, view:frame, ...(ratio !== undefined ? {ratio} : {}), ...(raw.build ? {build:builds(raw.build,people)} : {})};
}

function body(person) {
    const coords = person?.pose_keypoints_2d;
    check(Array.isArray(coords));
    const flat = Array.isArray(coords[0]);
    if (flat) check([18,25].includes(coords.length) && coords.every(p => Array.isArray(p) && p.length === 3));
    const values = flat ? coords.flat() : coords;
    check([54,75].includes(values.length) && values.every(Number.isFinite));
    const indices = values.length === 75 ? BODY25 : Array.from({length:18}, (_,i) => i);
    return indices.map(i => {
        const [x,y,c] = values.slice(3*i,3*i+3);
        check(range(c,0,1));
        if (!c) return null;
        check(range(x,-65536,65536) && range(y,-65536,65536));
        return [x,y];
    });
}

/** How much of the picture a person's joints span. */
function span(person) {
    const points = person.filter(Boolean);
    const side = k => Math.max(...points.map(p => p[k])) - Math.min(...points.map(p => p[k]));
    return side(0) * side(1);
}

/** DWPose and OpenPose. Keep the people in a common frame, including when the source lacks its canvas size. `dropped`:
 * how many more people it held than a pose takes; the largest stay, in their order. */
function openPose(data) {
    let people = data.people.map(body).filter(person => person.some(Boolean));
    check(people.length, 'poseNobody');
    const dropped = Math.max(0, people.length - MAX_PEOPLE);
    if (dropped) {
        const kept = new Set([...people].sort((a, b) => span(b) - span(a)).slice(0, MAX_PEOPLE));
        people = people.filter(person => kept.has(person));
    }
    const points = people.flat().filter(Boolean);
    const known = data.canvas_width !== undefined || data.canvas_height !== undefined;
    let w = data.canvas_width, h = data.canvas_height, x = 0, y = 0;
    if (known) check([w,h].every(n => Number.isInteger(n) && range(n,1,65536)));
    const normal = points.every(near);
    if (!known && normal) [w,h] = [832,1216];
    if (!known && !normal) {
        // Missing canvas dimensions: fit the joint bounds with margin, never stretch each person separately.
        const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
        const dx = Math.max(...xs)-Math.min(...xs), dy = Math.max(...ys)-Math.min(...ys);
        w = Math.max(dx,dy/3,1)*1.18;
        h = Math.max(dy,dx/3,1)*1.18;
        x = Math.min(...xs) - (w-dx)/2;
        y = Math.min(...ys) - (h-dy)/2;
    }
    const ratio = w/h, factor = known || normal ? Math.min(1,4096/Math.max(w,h)) : 1216/Math.max(w,h);
    const view = {width:Math.round(w*factor), height:Math.round(h*factor)};
    // ComfyUI's OpenPose node divides by the picture padded to a multiple of 64, yet names the size without the padding.
    const padded = known && normal ? [w,h].map(n => Math.ceil(n/64)*64/n) : [1,1];
    const projected = people.map(person => person.map(p => {
        if (!p) return null;
        const uv = normal ? p.map((n,k) => n*padded[k]) : [(p[0]-x)/w,(p[1]-y)/h];
        return near(uv) ? onEdge(uv) : null;
    })).filter(person => person.some(Boolean));
    check(projected.length, 'poseNobody');
    return {draft:portablePose({people:projected, ratio, view, aspect:aspectFor(ratio)}), fitted:!known, dropped};
}

export function parsePose(text) {
    let data;
    try { data = JSON.parse(text.replace(/^\uFEFF/,'')); }
    catch { throw new Error('poseInvalidJson'); }
    if (Array.isArray(data)) {
        check(data.length === 1,'poseSingleFrame');
        [data] = data;
    }
    check(Array.isArray(data?.people) && data.people.length <= 64);
    check(data.people.length, 'poseNobody');
    if (!Array.isArray(data.people[0])) return openPose(data);
    return {draft:portablePose(data), title:data.title};
}

export function exportPose(pose, title) {
    const value = { ...portablePose(pose), title:{zh:title, en:title} };
    const url = URL.createObjectURL(new Blob([JSON.stringify(value,null,2)], {type:'application/json'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = (title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,60) || 'pose') + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}
