/**
 * The job sheet's frames one at a time (逐格, ui_job_sheet_frame_cards.js): a strip of small numbered tabs fixed at
 * the top of the editor, the frame shown below. ‹ › go to the frame before and after (the arrow keys on the strip
 * too), + after the last tab adds one. A tab says whether its frame has words yet, whether it has runs of its own and
 * whether Prompt Studio edits it; its words are its tooltip. With many frames the tabs scroll sideways (the wheel
 * too), keeping the one shown in sight.
 */

import { translate as t } from './locales.js';

const WORDS = 80;

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(className, label, run, title = '') {
    const node = el('button', className, label);
    node.type = 'button';
    if (title) {
        node.title = title;
        node.setAttribute('aria-label', title);
    }
    node.onclick = run;
    return node;
}

/** `pick(index)` shows a frame, `add()` adds one. Returns {node, draw({frames, at, linked, full, wordsOf})}. */
export function createFrameStrip({ pick, add }) {
    const node = el('nav', 'anomalous-js-strip');
    node.setAttribute('aria-label', t('jobSheetStripLabel'));
    const tabs = el('div', 'anomalous-js-strip-tabs');
    tabs.setAttribute('role', 'tablist');
    let shown = { frames: [], at: 0 };
    const back = button('anomalous-js-strip-step', '‹', () => pick(shown.at - 1), t('jobSheetFramePrev'));
    const next = button('anomalous-js-strip-step', '›', () => pick(shown.at + 1), t('jobSheetFrameNext'));
    const plus = button('anomalous-js-strip-add', '+', () => add(), t('jobSheetAddFrame'));
    node.append(back, tabs, next);
    tabs.addEventListener('wheel', (event) => {
        if (tabs.scrollWidth <= tabs.clientWidth || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
        event.preventDefault();
        tabs.scrollLeft += event.deltaY;
    }, { passive: false });
    node.addEventListener('keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || event.target.closest('input, textarea')) return;
        event.preventDefault();
        pick(shown.at + (event.key === 'ArrowLeft' ? -1 : 1));
        requestAnimationFrame(() => tabs.querySelector('.is-on')?.focus());
    });

    /** Keeps the tab shown in sight, scrolling the strip only (never the page). */
    function reveal() {
        const on = tabs.querySelector('.is-on');
        if (!on) return;
        const left = on.offsetLeft - tabs.offsetLeft;
        if (left < tabs.scrollLeft) tabs.scrollLeft = left - 8;
        else if (left + on.offsetWidth > tabs.scrollLeft + tabs.clientWidth) tabs.scrollLeft = left + on.offsetWidth - tabs.clientWidth + 8;
    }

    /** `wordsOf(frame)`: what a tab says of its frame. */
    function draw({ frames, at, linked, full, wordsOf }) {
        shown = { frames, at };
        tabs.replaceChildren(...frames.map((frame, index) => {
            const words = wordsOf(frame);
            const tab = button('anomalous-js-strip-tab', String(index + 1), () => pick(index));
            tab.setAttribute('role', 'tab');
            tab.setAttribute('aria-selected', String(index === at));
            tab.tabIndex = index === at ? 0 : -1;
            tab.title = `#${index + 1}${t('wordColon')}${words ? (words.length > WORDS ? `${words.slice(0, WORDS)}…` : words) : t('jobSheetFrameEmpty')}`;
            tab.classList.toggle('is-on', index === at);
            tab.classList.toggle('is-empty', !words);
            tab.classList.toggle('is-own', Boolean(frame.count));
            tab.classList.toggle('is-linked', linked === frame);
            return tab;
        }), plus);
        back.disabled = at <= 0;
        next.disabled = at >= frames.length - 1;
        plus.disabled = full;
        requestAnimationFrame(reveal);
    }

    return { node, draw };
}
