/**
 * Draws a draft: an AI's SVG (already rebuilt from known shapes by api/svg_check.py) or a drawing file the user picked, as
 * pixels. Always through an <img>, where a drawing can run nothing and fetch nothing; it never enters the page.
 */

const BOX_SIDE = 640; // a part's box is measured on a picture this long: within two pixels in a thousand

function load(svg) {
    return new Promise((resolve, reject) => {
        const image = new Image();
        const timer = setTimeout(() => reject(new Error('The SVG took too long to draw: use simpler shapes and filters.')), 20000);
        image.onload = () => { clearTimeout(timer); resolve(image); };
        image.onerror = () => { clearTimeout(timer); reject(new Error('The browser cannot draw this SVG.')); };
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
}

function canvasOf(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

/** The drawing with only part `id` showing; what it is cut, shaded or masked with still counts. */
export function onlyPart(svg, id) {
    const style = `<style>svg{visibility:hidden}defs,mask,clipPath,marker,pattern,symbol,#${CSS.escape(id)}{visibility:visible}</style>`;
    return svg.replace(/<\/svg>\s*$/, style + '</svg>');
}

/** Where the pixels of `data` (RGBA, `width` wide) are not clear: [left, top, right, bottom] from 0 to 1, or null. */
export function boundsOf(data, width, height) {
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0, at = 3; y < height; y++) {
        for (let x = 0; x < width; x++, at += 4) {
            if (data[at] < 40) continue;
            if (x < left) left = x;
            if (x > right) right = x;
            if (y < top) top = y;
            bottom = y;
        }
    }
    return right < left ? null : [left / width, top / height, (right + 1) / width, (bottom + 1) / height];
}

/** For the server (api/drafts.py): {png: base64, boxes: {part id: box or null}}. */
export async function drawSvg({ svg, width, height, parts = [] }) {
    const canvas = canvasOf(width, height);
    canvas.getContext('2d').drawImage(await load(svg), 0, 0, width, height);
    const scale = Math.min(1, BOX_SIDE / Math.max(width, height));
    const [w, h] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
    const small = canvasOf(w, h).getContext('2d', { willReadFrequently: true });
    const boxes = {};
    for (const id of parts) {
        const image = await load(onlyPart(svg, id));
        small.clearRect(0, 0, w, h);
        small.drawImage(image, 0, 0, w, h);
        boxes[id] = boundsOf(small.getImageData(0, 0, w, h).data, w, h);
    }
    return { png: canvas.toDataURL('image/png').split(',')[1], boxes };
}

const MAX_SIDE = 4096, SVG_SIDE = 1536, MAX_FILE = 64 * 1024 * 1024;

/** An SVG file at `SVG_SIDE` on its longer side, in the shape of its own frame (an <img> of one with only a viewBox rounds that). */
async function drawingOf(file) {
    const root = new DOMParser().parseFromString(await file.text(), 'image/svg+xml').documentElement;
    const box = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const [w, h] = box.length === 4 ? box.slice(2) : ['width', 'height'].map(side => parseFloat(root.getAttribute(side)));
    if (root.nodeName !== 'svg' || !(w > 0) || !(h > 0)) return null;
    if (box.length !== 4) root.setAttribute('viewBox', `0 0 ${w} ${h}`);
    root.setAttribute('width', w * SVG_SIDE / Math.max(w, h));
    root.setAttribute('height', h * SVG_SIDE / Math.max(w, h));
    return load(new XMLSerializer().serializeToString(root));
}

/** A picture or drawing file as a canvas on white, no larger than a draft may be. */
export async function draftCanvas(file) {
    if (file.size > MAX_FILE) throw new Error('draftTooLarge');
    const drawing = /\.svg$/i.test(file.name) || file.type === 'image/svg+xml';
    const source = drawing ? await drawingOf(file).catch(() => null) : await createImageBitmap(file).catch(() => null);
    const [w, h] = [source?.naturalWidth ?? source?.width ?? 0, source?.naturalHeight ?? source?.height ?? 0];
    if (!w || !h) throw new Error(drawing ? 'draftBadSvg' : 'poseSaveBadPicture');
    const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
    const canvas = canvasOf(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
    const paint = canvas.getContext('2d', { alpha: false });
    paint.fillStyle = '#fff';
    paint.fillRect(0, 0, canvas.width, canvas.height);
    paint.drawImage(source, 0, 0, canvas.width, canvas.height);
    source.close?.();
    return canvas;
}

export const isDraftFile = name => /\.(svg|png|jpe?g|webp|bmp)$/i.test(String(name));
