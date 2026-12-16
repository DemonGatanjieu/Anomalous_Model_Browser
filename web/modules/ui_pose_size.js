/**
 * The pose library's output size, one choice per library window: follow the canvas (the default), keep the
 * pose's own framing, or a ratio / exact size. A quiet chip shows it; a small panel on document.body changes it.
 */
import { translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { RATIOS, clampSide, fitRatio, lockedPair, ratioName, resolveSize } from './pose_size.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

function button(className, label, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

/** `onChange()` runs after the size a pose resolves to may have changed (a pick, or a new canvas size). */
export function poseSizeChoice(scope, onChange) {
    const choice = { mode: 'canvas', width: 1024, height: 1024, lock: true };
    let canvas = null, closePanel = null;
    const chips = new Set();
    const resolve = original => resolveSize(choice, { canvas, original });
    const shownMode = () => choice.mode === 'canvas' && !canvas ? 'original' : choice.mode;

    function paintChip(entry) {
        const [w, h] = resolve(entry.original());
        entry.mode.textContent = t('poseSizeMode_' + shownMode());
        entry.dims.textContent = `${w} × ${h}`;
        // Following a canvas whose size could not be read: say so, rather than look like a choice.
        const unread = choice.mode === 'canvas' && !canvas;
        entry.node.classList.toggle('is-unread', unread);
        entry.node.title = t(unread ? 'poseSizeUnread' : 'poseSizeHint');
    }
    /** Every chip on the page; a chip once shown and now gone is forgotten. */
    function paint() {
        for (const entry of chips) {
            if (entry.node.isConnected) entry.shown = true;
            else if (entry.shown) chips.delete(entry);
            paintChip(entry);
        }
    }
    function changed() {
        paint();
        onChange();
    }

    /** The canvas's latent size ({width, height}) or nothing. */
    function setCanvas(size) {
        const next = size?.width && size?.height ? [size.width, size.height] : null;
        if (String(next) === String(canvas)) return;
        canvas = next;
        if (choice.mode === 'canvas') changed();
        else paint();
    }

    function openPanel(anchor, original) {
        closePanel?.();
        const panel = el('div', 'anomalous-pose-size-panel');
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', t('poseSize'));
        const modes = el('div', 'anomalous-pose-size-modes');
        modes.setAttribute('role', 'radiogroup');
        const ratios = el('div', 'anomalous-pose-size-ratios');
        const dims = el('div', 'anomalous-pose-size-dims');
        const number = side => {
            const input = el('input', 'anomalous-pose-size-input');
            Object.assign(input, { type: 'number', min: '16', max: '4096', step: '8', inputMode: 'numeric' });
            input.setAttribute('aria-label', t(side === 'width' ? 'poseSizeWidth' : 'poseSizeHeight'));
            input.onchange = () => {
                if (input.value === '') return draw();
                const [w, h] = resolve(original());
                const n = clampSide(input.value);
                custom(...(choice.lock ? lockedPair(side, n, w / h) : side === 'width' ? [n, h] : [w, n]));
            };
            input.onkeydown = event => { if (event.key === 'Enter') input.blur(); };
            return input;
        };
        const width = number('width'), height = number('height');
        const lock = button('anomalous-pose-size-tool', '', () => { choice.lock = !choice.lock; draw(); });
        lock.append(icon('lock', 15));
        lock.title = lock.ariaLabel = t('poseSizeLock');
        const swap = button('anomalous-pose-size-tool', '', () => {
            const [w, h] = resolve(original());
            custom(h, w);
        });
        swap.append(icon('swap', 15));
        swap.title = swap.ariaLabel = t('poseSizeSwap');
        dims.append(width, el('span', 'anomalous-pose-size-times', '×'), height, lock, swap);

        function custom(w, h) {
            Object.assign(choice, { mode: 'custom', width: w, height: h });
            draw();
            changed();
        }
        function draw() {
            const [w, h] = resolve(original());
            const current = shownMode();
            modes.replaceChildren(...['canvas', 'original', 'custom'].map(mode => {
                const size = mode === 'canvas' ? canvas : mode === 'original' ? original() : null;
                const pick = button('anomalous-pose-size-mode', '', () => {
                    if (mode === 'custom') return custom(w, h);
                    choice.mode = mode;
                    draw();
                    changed();
                });
                pick.setAttribute('role', 'radio');
                pick.setAttribute('aria-checked', String(current === mode));
                pick.disabled = mode === 'canvas' && !canvas;
                pick.append(el('span', '', t('poseSizeMode_' + mode)),
                    el('small', '', size ? size.join(' × ') : mode === 'canvas' ? t('poseSizeNoCanvas') : ''));
                return pick;
            }));
            const named = ratioName(w, h);
            ratios.replaceChildren(...RATIOS.map(([a, b]) => {
                const pick = button('anomalous-pose-size-ratio', `${a}:${b}`, () => custom(...fitRatio(a, b, w * h)));
                pick.setAttribute('aria-pressed', String(choice.mode === 'custom' && named === `${a}:${b}`));
                return pick;
            }));
            width.value = String(w);
            height.value = String(h);
            lock.setAttribute('aria-pressed', String(choice.lock));
        }
        panel.append(el('div', 'anomalous-pose-size-head', t('poseSize')), modes, ratios, dims);
        document.body.append(panel);
        draw();
        const place = () => {
            const box = anchor.getBoundingClientRect(), own = panel.getBoundingClientRect();
            const below = box.bottom + 6 + own.height <= innerHeight - 8;
            panel.style.left = Math.max(8, Math.min(box.left, innerWidth - own.width - 8)) + 'px';
            panel.style.top = Math.max(8, below ? box.bottom + 6 : box.top - 6 - own.height) + 'px';
        };
        place();
        anchor.setAttribute('aria-expanded', 'true');
        const onPointer = event => {
            if (!panel.contains(event.target) && !anchor.contains(event.target)) close();
        };
        const onKey = event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopImmediatePropagation();
            close();
            anchor.focus({ preventScroll: true });
        };
        window.addEventListener('pointerdown', onPointer, true);
        window.addEventListener('keydown', onKey, true);
        window.addEventListener('resize', place);
        const release = scope.onDispose(() => close());
        function close() {
            if (closePanel !== close) return;
            closePanel = null;
            release();
            panel.remove();
            anchor.setAttribute('aria-expanded', 'false');
            window.removeEventListener('pointerdown', onPointer, true);
            window.removeEventListener('keydown', onKey, true);
            window.removeEventListener('resize', place);
        }
        closePanel = close;
        modes.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true });
    }

    /** A chip for the pose whose own size is `original()`; a click opens the panel. */
    function chip(original) {
        const node = button('anomalous-pose-size-chip', '', () => {
            if (closePanel && node.getAttribute('aria-expanded') === 'true') return closePanel();
            openPanel(node, original);
        });
        node.setAttribute('aria-haspopup', 'dialog');
        node.setAttribute('aria-expanded', 'false');
        const entry = { node, original, mode: el('span', 'anomalous-pose-size-mode-word'), dims: el('span', 'anomalous-pose-size-dims-word') };
        node.append(icon('page', 14), entry.mode, entry.dims);
        chips.add(entry);
        paintChip(entry);
        return node;
    }

    return { chip, resolve, setCanvas, repaint: paint };
}
