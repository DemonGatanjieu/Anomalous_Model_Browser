/**
 * Where the figure is in a pose's preview, so the dock's list can show it large in a small tile
 * (styles/83-pose-list.css) instead of a thin stick in the middle of the whole picture. Read from the
 * picture once it has loaded: everything brighter than its black ground. Kept per picture; one that
 * cannot be read, or is empty, stays whole.
 */
const found = new Map();
const LONG = 96, GROUND = 40;

function bounds(img) {
    const k = LONG / Math.max(img.naturalWidth, img.naturalHeight, 1);
    const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const pen = canvas.getContext('2d', { willReadFrequently: true });
    pen.drawImage(img, 0, 0, w, h);
    const { data } = pen.getImageData(0, 0, w, h);
    let left = w, top = h, right = -1, bottom = -1;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            if (Math.max(data[i], data[i + 1], data[i + 2]) < GROUND) continue;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
        }
    }
    if (right < 0) return null;
    return { x: left / w, y: top / h, w: (right + 1 - left) / w, h: (bottom + 1 - top) / h, ratio: w / h };
}

function frame(img, box) {
    if (!box) return;
    for (const [key, value] of Object.entries(box)) img.style.setProperty('--amb-fig-' + key, value.toFixed(4));
    img.classList.add('is-framed');
}

/** Mark `img` (a card's thumbnail) with its figure's box once known. */
export function frameFigure(img) {
    const known = found.get(img.src);
    if (known !== undefined) return frame(img, known);
    img.addEventListener('load', () => {
        let box = null;
        try { box = bounds(img); } catch { /* not readable: shown whole */ }
        found.set(img.src, box);
        frame(img, box);
    }, { once: true });
}
