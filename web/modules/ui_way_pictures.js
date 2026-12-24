/**
 * What each way of making pictures does, as a strip of small drawings (what goes in, what happens, what comes out),
 * for the way's side of the AI page (ui_ai_blocks.js). One figure and one landscape are drawn once and painted with
 * different sets of colours (PAINTS): as a picture, as line art, as near and far, as a grey doll. So a way's strip
 * (WAYS, by the block's file name in api/blocks/) only says what differs from drawing to drawing, and a change is
 * easy to see. The words under the drawings are the block's own (its guide's "steps", one each).
 * Static SVG text only; nothing from a user or a file goes into it. They are sketches, not results: the page says so.
 */

import { el } from './ui_dom.js';
import { icon } from './ui_ai_icons.js';

const W = 160;
const H = 120;

// Each set of colours by part. `line`: every shape gets an outline in it; `plain`: no face (a doll, near and far).
const DAY = {
    sky: '#c6dafb', sun: '#f9cf62', cloud: '#f4f8ff', far: '#9cc3e6', near: '#7cc4b4', ground: '#58a99a', trunk: '#8b6f5e', leaf: '#3f8b80',
    skin: '#ffdfcd', hair: '#4a5899', dress: '#fbfcff', trim: '#f2b740', shoe: '#4a5899', balloon: '#ef7f76', string: '#6d7690', eye: '#333c6e', blush: '#ffb4a2', mouth: '#c65f58',
};
const PAINTS = {
    day: DAY,
    // The same landscape in autumn: what is where stays, the content is new.
    autumn: { ...DAY, sky: '#fbe3c4', sun: '#f08a5d', cloud: '#fff4e2', far: '#d9b9a0', near: '#e0a458', ground: '#b9783f', leaf: '#d5632f', trunk: '#6e4a3a', hair: '#7a3d2b', dress: '#6d3f5b', trim: '#f7d08a', shoe: '#4a2b33', balloon: '#f3c04f' },
    // Another way of painting: few colours, ink outlines.
    print: { ...DAY, line: '#3a2a35', sky: '#f4e6d0', sun: '#d9574a', cloud: '#fffaf0', far: '#e3c9ab', near: '#cfa97f', ground: '#a87b5d', leaf: '#7d8f69', trunk: '#5b4238', skin: '#fff0df', hair: '#3a2a35', dress: '#d9574a', trim: '#f4e6d0', shoe: '#3a2a35', balloon: '#f4e6d0', string: '#3a2a35' },
    lines: { line: '#3b4058', all: '#ffffff', eye: '#3b4058', mouth: '#3b4058', string: '#3b4058' },
    // White on black: the outlines a control model follows.
    edges: { line: '#eef2ff', all: '#14161f', eye: '#eef2ff', mouth: '#eef2ff', string: '#eef2ff' },
    depth: { plain: true, sky: '#0d0e13', sun: '#0d0e13', cloud: '#0d0e13', far: '#2c2f38', near: '#4b4f5b', ground: '#767b88', trunk: '#8f94a1', leaf: '#8f94a1', skin: '#f3f4f8', hair: '#e2e4ec', dress: '#f3f4f8', trim: '#f3f4f8', shoe: '#f3f4f8', balloon: '#dcdfe8', string: '#dcdfe8' },
    // A 3D stage: grey figure, only the prop in its colour.
    doll: { plain: true, sky: '#e6eaf2', sun: '#e6eaf2', cloud: '#e6eaf2', far: '#d2d8e3', near: '#c3cad7', ground: '#b2bac9', trunk: '#a3abbb', leaf: '#aab2c1', skin: '#9aa2b3', hair: '#858ea1', dress: '#a7afbf', trim: '#8e97a9', shoe: '#858ea1', balloon: '#ef7f76', string: '#6d7690' },
    // Masked off, as with tape: the part a redraw leaves alone.
    held: { plain: true, skin: '#a9b8f2', hair: '#8c9dea', dress: '#b9c5f6', trim: '#8c9dea', shoe: '#8c9dea', balloon: '#a9b8f2', string: '#8c9dea' },
    // A first sketch: flat colours, nothing finished.
    rough: { ...DAY, plain: true, sun: '#f6dc98', cloud: '#c6dafb', leaf: '#6fae9f', dress: '#e6ebf7', trim: '#e6ebf7' },
};

const shape = (paint, part, tag, inside = '') => {
    const fill = paint.all || paint[part];
    const line = paint.line ? ` stroke="${paint.line}" stroke-width="1.1" stroke-linejoin="round"` : '';
    return `<${tag} fill="${fill}"${line}${inside ? `>${inside}</${tag.split(' ')[0]}>` : '/>'}`;
};
/** A limb: a thick line with round ends, with an outline of its own where the paint has one. */
const limb = (paint, part, d, width) => {
    const stroke = (color, wide) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${wide}" stroke-linecap="round" stroke-linejoin="round"/>`;
    return (paint.line ? stroke(paint.line, width + 2.2) : '') + stroke(paint.all || paint[part], width);
};
const thin = (color, d, width = 1, extra = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
const rect = (x, y, w, h, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${extra}/>`;
const dot = (x, y, r, fill, extra = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"${extra}/>`;
const soft = (inside, much = 1) => `<g class="anomalous-way-soft" style="--soft:${much}px">${inside}</g>`;
/** `inside` seen through a window: the part `from` "x y w h" of a drawing, at x, y, w, h. */
const view = (inside, from, x = 0, y = 0, w = W, h = H) => `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="${from}" preserveAspectRatio="xMidYMid slice">${inside}</svg>`;

/** The hills. `fine`: with the details a redraw adds. */
function hills(name = 'day', fine = false) {
    const paint = PAINTS[name];
    const tree = (x, y, s) => shape(paint, 'trunk', `rect x="${x - 2 * s}" y="${y - 12 * s}" width="${4 * s}" height="${13 * s}"`)
        + shape(paint, 'leaf', `ellipse cx="${x}" cy="${y - 22 * s}" rx="${12 * s}" ry="${14 * s}"`);
    const light = !fine ? '' : thin('#d3e4f7', 'M8 63 30 48 41 57M103 53 122 43 136 54', 1.6) + thin('#a9dccf', 'M34 77q14-4 28 2M100 83q18-6 36-6', 1.4);
    const more = !fine ? '' : [
        dot(24, 63, 3.4, '#63ab9e'), dot(17, 70, 3, '#2f746b'), dot(29, 72, 2.6, '#63ab9e'), dot(139, 70, 2.6, '#63ab9e'), dot(133, 75, 2.4, '#2f746b'),
        ...[[12, 104, '#f9cf62'], [30, 112, '#ef7f76'], [46, 101, '#fbfcff'], [112, 110, '#f9cf62'], [128, 102, '#fbfcff'], [148, 111, '#ef7f76']].map(([x, y, c]) => thin('#3f8b80', `M${x} ${y}v5`, 1) + dot(x, y, 2.1, c)),
        thin('#3f8b80', 'M4 114l2-5 2 5M60 112l2-5 2 5M98 104l2-5 2 5M138 99l2-5 2 5', 1.1), thin('#ffffff', 'M38 20q6-6 13-2M118 27q6-5 11-1', 1.5),
    ].join('');
    return shape(paint, 'sky', `rect x="-1" y="-1" width="${W + 2}" height="${H + 2}"`)
        + shape(paint, 'sun', 'circle cx="24" cy="24" r="9"')
        + shape(paint, 'cloud', 'path d="M34 28a6 6 0 0 1 5-8 8 8 0 0 1 14-1 6 6 0 0 1 4 9z"') + shape(paint, 'cloud', 'path d="M114 34a5 5 0 0 1 4-7 7 7 0 0 1 12 0 5 5 0 0 1 4 7z"')
        + shape(paint, 'far', 'path d="M-2 74 30 47 58 70 92 58 122 42 162 72V122H-2z"') + shape(paint, 'near', 'path d="M-2 84Q30 66 70 80T162 76V122H-2z"')
        + shape(paint, 'ground', 'path d="M-2 98Q50 84 100 93T162 92V122H-2z"') + light + tree(22, 92, 1) + tree(137, 88, 0.72) + more;
}

/** A city at night, for "another scene". */
function city() {
    const house = (x, y, w, fill) => rect(x, y, w, 100 - y, fill) + [0, 1, 2, 3].map(row => [0, 1].map(col => (row * 2 + col + x) % 3 === 0 || y + 6 + row * 11 > 88 ? ''
        : rect(x + 4 + col * (w / 2 - 1), y + 6 + row * 11, 5, 5.5, '#ffd978', ' rx="0.8"')).join('')).join('');
    return rect(-1, -1, W + 2, H + 2, '#262b57') + dot(28, 24, 9, '#fdeeb8') + dot(32, 21, 8, '#262b57')
        + [[56, 14], [74, 30], [100, 12], [128, 24], [148, 10], [12, 46]].map(([x, y]) => dot(x, y, 0.9, '#cfd8ff')).join('')
        + house(2, 54, 24, '#3a4180') + house(28, 40, 22, '#46509a') + house(108, 46, 24, '#3a4180') + house(134, 34, 26, '#46509a')
        + rect(-1, 98, W + 2, 24, '#343a70') + rect(-1, 98, W + 2, 1.6, '#5561ab');
}

/** The sea at dusk: a background the user brings. */
const sea = () => rect(-1, -1, W + 2, H + 2, '#ffd3bd') + dot(116, 48, 14, '#ff9d7a') + rect(-1, 50, W + 2, 36, '#6b8fd6') + thin('#ffc9b3', 'M100 57h32M106 64h22M111 71h12', 2)
    + `<path d="M-1 88Q40 78 80 86T161 82V121H-1z" fill="#f2dcae"/>` + thin('#ffffff', 'M-1 87Q40 77 80 85T161 81', 2) + `<path d="M34 60h18l-4 6H38z" fill="#4a5899"/><path d="M43 40v18h11z" fill="#fbfcff"/>`;

/** The figure, one arm up. `paint`: a name of PAINTS; `who` 'boy': someone else in the same pose; `fine`: finished with
 *  care; `mood`: its face; `blur`: the face and the hand smudged; `prop` false: without the balloon. */
function figure(name = 'day', { who = 'girl', fine = false, mood = 'calm', blur = false, prop = true } = {}) {
    const boy = who === 'boy';
    const paint = boy && name === 'day' ? { ...PAINTS.day, hair: '#6e4b3c', dress: '#7fa7ea', trim: '#5b83d6', shoe: '#3d4668' } : PAINTS[name];
    const face = paint.plain ? '' : [
        paint.blush ? dot(72.5, 46.5, 2.2, paint.blush) + dot(87.5, 46.5, 2.2, paint.blush) : '',
        mood === 'smile' ? thin(paint.eye, 'M72.5 43q2.4-3.4 4.8 0M82.7 43q2.4-3.4 4.8 0', 1.5)
            : `<ellipse cx="75" cy="42.5" rx="1.7" ry="2.6" fill="${paint.eye}"/><ellipse cx="85" cy="42.5" rx="1.7" ry="2.6" fill="${paint.eye}"/>`,
        fine && mood !== 'smile' ? dot(75.6, 41.4, 0.7, '#ffffff') + dot(85.6, 41.4, 0.7, '#ffffff') : '',
        mood === 'smile' ? `<path d="M76.4 47.4q3.6 4.6 7.2 0z" fill="${paint.mouth}"/>` : mood === 'sad' ? thin(paint.mouth, 'M77.4 50q2.6-2.6 5.2 0', 1.3) + thin(paint.eye, 'M71.8 38.2l4-1.4M88.2 38.2l-4-1.4', 1)
            : thin(paint.mouth, 'M77.8 48.6q2.2 1.6 4.4 0', 1.2),
    ].join('');
    const smudge = blur ? soft(dot(80, 43.5, 7.6, paint.skin) + thin(paint.eye, 'M73 42l4 2M83 43l4-2', 2.4) + thin(paint.mouth, 'M77 49l5 1', 2), 1) + soft(dot(104, 38, 5, paint.skin) + thin('#d9a08c', 'M101 36l6 3M103 41l4-5', 1.6), 0.8) : '';
    const back = boy ? '' : shape(paint, 'hair', 'path d="M65.5 40C64 58 62 68 59 77q8 4 12-1 9 3 18 0 4 5 12 1C98 68 96 58 94.5 40z"');
    const clothes = boy
        ? limb(paint, 'shoe', 'M76 82 75 104M84 82 85 104', 6.4) + shape(paint, 'dress', 'path d="M72 56q8-3 16 0l1.5 28h-19z"')
        : limb(paint, 'skin', 'M75.5 84 74.5 103M84.5 84 85.5 103', 4.6) + limb(paint, 'shoe', 'M74.5 99v7M85.5 99v7', 5.4)
            + shape(paint, 'dress', 'path d="M73 56q7-3 14 0l10 32q-17 7-34 0z"') + shape(paint, 'trim', 'path d="M64.6 83.4q15.4 6.4 30.8 0l1.6 4.6q-17 7-34 0z"');
    const care = !fine ? '' : thin('#cdd6ee', 'M75 66l-5 17M80 64v21M85 66l5 17', 1.1) + thin('#fff3c9', 'M66 86.2q14 5.4 28 0', 1)
        + thin('#8b9ae0', 'M70 34q3-7 9-8M63 70q3-8 3.4-16M97.6 71q-2.6-8-3-15', 1.6) + `<path d="M76 57l4 3 4-3-1.4 6h-5.2z" fill="${paint.trim}"/>`;
    const bangs = boy ? 'path d="M66.5 40q-1-15 13.5-15.5T93.5 40l-4-6-4 3-4-5-5 5-4-3z"' : 'path d="M66 45q-3-20 14-20.5T94 45q-1-7-5-10-4 3-9 3t-9-3q-4 3-5 10z"';
    const bow = boy ? '' : shape(paint, 'trim', 'path d="M88 27l8-5 1 10zM88 27l-6-5-1 9z"');
    const held = prop ? thin(paint.string, 'M104 38Q109 30 112 26', 1.1) + shape(paint, 'balloon', 'ellipse cx="114" cy="15" rx="9" ry="10.5"') + (paint.plain || paint.all ? '' : thin('#ffffff', 'M109 12q1-4 4-5', 1.4)) : '';
    return `<g>${held}${back}${limb(paint, 'skin', 'M73.5 59 64 69.5 69 79', 4.4)}${limb(paint, 'skin', 'M86.5 59 98.5 53 104 38', 4.4)}${clothes}`
        + `${limb(paint, 'skin', 'M80 50v5', 4.6)}${shape(paint, 'skin', 'ellipse cx="80" cy="40.5" rx="12" ry="12.6"')}${face}${smudge}${shape(paint, 'hair', bangs)}${bow}${care}</g>`;
}

const BONES = [['M80 42 80 57', '#ff6b6b'], ['M80 57 73 59', '#ff9f43'], ['M73 59 64 69.5', '#feca57'], ['M64 69.5 69 79', '#c8e65a'], ['M80 57 87 59', '#54d98c'], ['M87 59 98.5 53', '#2ed9c3'], ['M98.5 53 104 38', '#48c6ff'],
    ['M80 57 76 83', '#5b9dff'], ['M76 83 74.5 104', '#7c7cff'], ['M80 57 84 83', '#b07cff'], ['M84 83 85.5 104', '#ff7cd9']];
/** The figure's pose as a coloured skeleton on black. */
const skeleton = () => rect(-1, -1, W + 2, H + 2, '#0f1117') + BONES.map(([d, color]) => thin(color, d, 3.4)).join('')
    + [[80, 42], [80, 57], [73, 59], [64, 69.5], [69, 79], [87, 59], [98.5, 53], [104, 38], [76, 83], [74.5, 104], [84, 83], [85.5, 104]].map(([x, y]) => dot(x, y, 2.3, '#ffffff')).join('');

const scene = (paint = 'day', who = {}, fine = false) => hills(paint, fine) + figure(paint, who);
const finished = () => scene('day', { fine: true }, true);
const DASH = ' stroke-dasharray="5 3.4"';
const marked = d => thin('#ffffff', d, 3.6) + thin('#e0524a', d, 2, DASH);
const round = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const box = (x, y, w, h) => `M${x} ${y}h${w}v${h}h${-w}z`;
const checks = () => rect(-1, -1, W + 2, H + 2, '#f3f5fa') + Array.from({ length: 48 }, (_, i) => ((i % 8) + Math.floor(i / 8)) % 2 ? rect((i % 8) * 20, Math.floor(i / 8) * 20, 20, 20, '#d5dbe8') : '').join('');
/** The part that will be redrawn in full colour, the rest veiled or masked off. */
const only = part => (part === 'figure' ? hills() + rect(-1, -1, W + 2, H + 2, '#161a2c', ' opacity="0.72"') + `<g class="anomalous-way-lit">${figure()}</g>`
    : hills() + figure('held'));
/** A picture still small: it stands in the middle of the space it will fill. */
const small = inside => rect(0, 0, W, H, 'none') + view(inside, `0 0 ${W} ${H}`, 34, 25.5, 92, 69) + thin('#8d97b5', box(3, 3, W - 6, H - 6), 1.4, DASH) + thin('#8d97b5', 'M30 22 14 10M14 16v-6h6M130 98l16 12M146 104v6h-6', 1.6);
/** A close look at a part of the picture, in a round-cornered window with its own edge. */
const loupe = (inside, from, x, y, w, h) => view(inside, from, x, y, w, h) + `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="none" stroke="#ffffff" stroke-width="2.4"/>`;
/** A hand, large: `good` with five fingers, else with one too many, bent. */
const hand = good => rect(-1, -1, W + 2, H + 2, '#c6dafb') + [limb(DAY, 'skin', 'M80 124V92', 30)]
    .concat((good ? ['M66 76 56 34', 'M76 72 73 24', 'M87 72 90 25', 'M97 76 107 37'] : ['M62 78 42 52 50 34', 'M70 72 62 28', 'M79 72 84 44 74 22', 'M88 72 92 26', 'M96 74 112 52 104 32']).map(d => limb(DAY, 'skin', d, 10.5)),
        limb(DAY, 'skin', good ? 'M66 92 44 74' : 'M66 96 36 88', 11), [`<rect x="60" y="66" width="42" height="42" rx="14" fill="${DAY.skin}"/>`],
        thin('#e8b39d', good ? 'M70 90q10 6 22 0M72 79l0-5M82 77v-5M92 79v-5' : 'M68 86q14 10 26-2M74 80l-2-7M86 78l3-6', 1.6)).join('');
const words = () => rect(-1, -1, W + 2, H + 2, '#232a45') + rect(22, 26, 116, 56, '#fbfcff', ' rx="9"') + '<path d="M40 80v16l16-16z" fill="#fbfcff"/>'
    + rect(34, 39, 66, 6, '#8fa9e8', ' rx="3"') + rect(34, 51, 90, 6, '#c4d1f2', ' rx="3"') + rect(34, 63, 44, 6, '#c4d1f2', ' rx="3"') + rect(82, 61, 1.8, 10, '#4a5899');
const TAGS = [['1girl', 18, 20, 34], ['blue hair', 58, 20, 52], ['white dress', 18, 44, 62], ['balloon', 86, 44, 46], ['outdoors', 18, 68, 50], ['tree', 74, 68, 30], ['arm up', 18, 92, 42], ['cloud', 66, 92, 36]];
const tags = () => rect(-1, -1, W + 2, H + 2, '#232a45') + TAGS.map(([text, x, y, w]) => rect(x, y - 9, w, 17, '#3a4675', ' rx="8.5"') + `<text x="${x + w / 2}" y="${y + 3.2}" text-anchor="middle" font-size="9.5" fill="#e6ecff">${text}</text>`).join('');
const crate = '<path d="M108 82h26v24h-26z" fill="#c98a52"/><path d="M108 82h26v24h-26zM108 82l26 24M134 82l-26 24" fill="none" stroke="#8a5a34" stroke-width="2"/>';
const seams = () => finished() + thin('#ffffff', `M${W / 3} 0V${H}M${W * 2 / 3} 0V${H}M0 ${H / 2}H${W}`, 1.6, DASH) + `<path d="${box(W / 3, 0, W / 3, H / 2)}" fill="none" stroke="#f9cf62" stroke-width="3"/>`;
const FACE = '58 24 44 33';

// Each way's drawings, in order; "+" before one: it is given together with the one before, not made from it.
export const WAYS = {
    picture: [words, finished],
    inpaint_basic: [() => view(scene('day', { mood: 'sad' }) + marked(round(80, 43, 15.5)), '44 14 72 54'), () => view(scene('day', { mood: 'smile' }), '44 14 72 54')],
    inpaint_crop_stitch: [() => scene('day', { blur: true }) + marked(box(62, 24, 36, 34)), () => view(scene('day', { fine: true, mood: 'smile' }), FACE) + thin('#e0524a', box(4, 4, W - 8, H - 8), 2.4, DASH), () => scene('day', { fine: true, mood: 'smile' })],
    inpaint_lanpaint: [() => scene() + crate + marked(round(121, 94, 21)), scene],
    change_scene: [scene, () => checks() + figure('day', { prop: true }), () => city() + figure()],
    place_in_scene: [scene, '+', sea, () => sea() + figure()],
    control_pose: [() => city() + figure('day', { who: 'boy', prop: false }), skeleton, scene],
    control_pose_preset: [skeleton, scene],
    control_depth: [() => scene('day', { who: 'boy' }), () => scene('depth'), () => scene('autumn')],
    control_depth_preset: [() => scene('depth'), () => scene('autumn')],
    color_lineart: [() => scene('lines'), scene],
    restyle: [scene, () => scene('edges'), () => scene('print')],
    draft_finish: [() => scene('rough'), finished],
    draft_reference: [() => scene('doll'), finished],
    refine_other_model: [scene, finished],
    refine_character: [scene, () => only('figure'), () => scene('day', { fine: true })],
    refine_background: [scene, () => only('hills'), () => scene('day', {}, true)],
    switch_midway: [() => soft(scene(), 3.2), finished],
    upscale: [() => small(scene()), scene],
    upscale_tile: [() => small(scene()), finished],
    upscale_tiled: [() => small(scene()), seams, finished],
    upscale_character: [() => small(soft(hills(), 1.8) + figure()), () => soft(hills(), 1.8) + figure('day', { fine: true })],
    detail_face_hands: [() => scene('day', { blur: true }), () => scene('day', { blur: true }) + loupe(scene('day', { fine: true, prop: false }), '64 28 32 27', 6, 22, 62, 52) + loupe(hand(true), '36 18 88 80', 112, 52, 44, 40), () => scene('day', { fine: true })],
    fix_hands: [() => hand(false), () => small(scene('day', { blur: true })), () => hand(true)],
    extract_pose: [scene, skeleton],
    extract_depth: [scene, () => scene('depth')],
    remove_background: [scene, () => checks() + figure()],
    tags_from_picture: [scene, tags],
};

/** The strip of way `name`, `steps` the words under its drawings, `note` a word that they are sketches; null for a way without. */
export function wayPictures(name, steps, note) {
    const drawings = WAYS[name];
    if (!drawings || !steps?.length) return null;
    const strip = el('div', 'anomalous-way-strip');
    let at = 0;
    let joined = false;
    for (const draw of drawings) {
        if (draw === '+') { joined = true; continue; }
        const frame = el('div', 'anomalous-way-frame');
        frame.innerHTML = `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${draw()}</svg>`;
        if (at) {
            const between = el('span', 'anomalous-way-between', joined ? '+' : '');
            if (!joined) between.append(icon('arrowRight', 18));
            between.setAttribute('aria-hidden', 'true');
            frame.append(between);
        }
        joined = false;
        const step = el('figure', 'anomalous-way-step');
        step.append(frame, el('figcaption', '', steps[at] || ''));
        strip.append(step);
        at++;
    }
    const box = el('div', 'anomalous-way-pictures');
    box.append(strip, el('small', '', note));
    return box;
}
