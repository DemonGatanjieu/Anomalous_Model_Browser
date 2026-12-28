/**
 * The shell's left icon rail: one entry for each place to go, always the same ones in the same order,
 * and the settings button at its foot (`foot`, ui_sidebar.js). What is not a place has its spot on the
 * page it belongs to: combos and saves are tabs of Workflows (ui_workflow_tabs.js), Model Check a button
 * there, the scan one on Models, the activity on Home; Current node opens from the node.
 * Old ids are kept (`#anomalous-models-btn` …) so other modules still find them.
 */

import { translate as t } from './locales.js';
import { isTtsInstalled } from './audio_engines.js';

// One line style for the rail (Google's rounded outline): 20 px, 1.8 strokes, round ends.
const icon = paths => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

export const PAGE_ICONS = {
    home: icon('<path d="M4 10.2 12 4l8 6.2V19a1.5 1.5 0 0 1-1.5 1.5H15v-5a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v5H5.5A1.5 1.5 0 0 1 4 19z"/>'),
    ai: icon('<path d="M10.5 3.5c.8 4.6 2.6 6.4 7.2 7.2-4.6.8-6.4 2.6-7.2 7.2-.8-4.6-2.6-6.4-7.2-7.2 4.6-.8 6.4-2.6 7.2-7.2z"/><path d="M18.5 14.8c.3 1.7.9 2.3 2.6 2.6-1.7.3-2.3.9-2.6 2.6-.3-1.7-.9-2.3-2.6-2.6 1.7-.3 2.3-.9 2.6-2.6z"/>'),
    models: icon('<path d="M12 3.2 19.6 7.6v8.8L12 20.8l-7.6-4.4V7.6z"/><path d="M4.6 7.7 12 12l7.4-4.3M12 12v8.6"/>'),
    gallery: icon('<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="9.8" r="1.7"/><path d="m4 17 4.6-4.2a1 1 0 0 1 1.3 0l3 2.6 2.2-1.9a1 1 0 0 1 1.3 0L20 17"/>'),
    recipes: icon('<rect x="8.75" y="3.5" width="6.5" height="5" rx="1.5"/><rect x="3.5" y="15.5" width="6.5" height="5" rx="1.5"/><rect x="14" y="15.5" width="6.5" height="5" rx="1.5"/><path d="M12 8.5V12M6.75 15.5v-2A1.5 1.5 0 0 1 8.25 12h7.5a1.5 1.5 0 0 1 1.5 1.5v2"/>'),
    combos: icon('<path d="M12 3.8 20 8l-8 4.2L4 8z"/><path d="m4 12 8 4.2 8-4.2"/><path d="m4 16 8 4.2 8-4.2"/>'),
    prompts: icon('<path d="M10 12.5H5.5A1.5 1.5 0 0 1 4 11V8.5A1.5 1.5 0 0 1 5.5 7h3A1.5 1.5 0 0 1 10 8.5V14a4 4 0 0 1-4 4"/><path d="M20 12.5h-4.5A1.5 1.5 0 0 1 14 11V8.5A1.5 1.5 0 0 1 15.5 7h3A1.5 1.5 0 0 1 20 8.5V14a4 4 0 0 1-4 4"/>'),
    voices: icon('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>'),
    // Not rail entries: Characters, Combos and Saves are tabs of Workflows (ui_workflow_tabs.js).
    cast: icon('<rect x="4.5" y="3.5" width="15" height="17" rx="2.5"/><circle cx="12" cy="9.5" r="2.6"/><path d="M7.5 17c.6-2.4 2.3-3.7 4.5-3.7s3.9 1.3 4.5 3.7"/>'),
    saves: icon('<rect x="8" y="3.5" width="12.5" height="12.5" rx="2.5"/><path d="M16 19.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5V10A1.5 1.5 0 0 1 5 8.5"/><path d="M14.25 7v6M11.25 10h6"/>'),
    poses: icon('<circle cx="12" cy="5" r="2"/><path d="M12 7.5v6.5M6.5 11l5.5-1.5 4.5-4M12 14l-3.5 6.5M12 14l3.5 6.5"/>'),
};

/**
 * The rail from top to bottom, number keys 1-9 with it. `audio`: the page belongs to the audio domain
 * and shows only while Anomalous_TTS is installed; it stays last, so no other key moves.
 */
export const RAIL_PAGES = Object.freeze([
    { page: 'home', id: 'anomalous-home-btn', labelKey: 'shellHome' },
    { page: 'models', id: 'anomalous-models-btn', labelKey: 'models' },
    { page: 'gallery', id: 'anomalous-gallery-btn', labelKey: 'gallery' },
    { page: 'recipes', id: 'anomalous-notebook-btn', labelKey: 'recipeTitle' },
    { page: 'prompts', id: 'anomalous-prompts-btn', labelKey: 'shellPrompts' }, // Prompt Studio as a page
    { page: 'poses', id: 'anomalous-poses-btn', labelKey: 'posePickerTitle', railKey: 'poseRail' }, // the control library (ui_pose_picker.js)
    { page: 'ai', id: 'anomalous-ai-btn', labelKey: 'shellAi', railKey: 'shellAiRail' }, // the AI workbench (ui_ai_workbench.js)
    { page: 'voices', id: 'anomalous-voices-btn', labelKey: 'shellVoices', audio: true }, // with Voice-over and Audio as its views
]);

const div = className => Object.assign(document.createElement('div'), { className });

/**
 * Builds the rail; its logo is `.anomalous-rail-brand`. Returns its controller (`owner.rail`, ui_sidebar.js):
 * `root`, `foot`, `items` (Map page → button), `visiblePages()`, the entry lit (`setActive`), news dots
 * (`setNews`), `withholdVoices(on)` and `refreshLanguage()`.
 */
export function createShellRail(owner) {
    let installed = false; // Anomalous_TTS: known once ComfyUI answered
    let withheld = false;
    const voicesShown = () => installed && !withheld;
    const root = document.createElement('nav');
    root.id = 'anomalous-rail';
    root.setAttribute('aria-label', 'Anomalous');

    const brand = document.createElement('button');
    brand.type = 'button';
    brand.className = 'anomalous-rail-brand';
    brand.textContent = 'A';
    brand.tabIndex = -1;
    brand.setAttribute('aria-hidden', 'true');

    const nav = div('anomalous-rail-nav');
    const marker = div('anomalous-rail-marker');
    const audioSep = div('anomalous-rail-sep');
    nav.appendChild(marker);
    const items = new Map();
    for (const entry of RAIL_PAGES) {
        if (entry.audio && !audioSep.parentNode) nav.appendChild(audioSep);
        const button = document.createElement('button');
        button.type = 'button';
        button.id = entry.id;
        button.className = 'anomalous-rail-item';
        button.dataset.page = entry.page;
        button.innerHTML = PAGE_ICONS[entry.page]; // static markup only
        button.appendChild(Object.assign(document.createElement('span'), { className: 'anomalous-rail-label' }));
        button.onclick = () => owner.goTo(entry.page, { fromRail: true });
        items.set(entry.page, button);
        nav.appendChild(button);
    }

    const foot = div('anomalous-rail-foot');
    root.append(brand, nav, div('anomalous-rail-spacer'), foot);

    const visiblePages = () => RAIL_PAGES.filter(entry => !entry.audio || voicesShown());

    // The tooltip names the entry and its number key: 1-9 down the entries shown (ui_shell_nav.js).
    const refreshLanguage = () => {
        const shown = visiblePages();
        for (const entry of RAIL_PAGES) {
            const button = items.get(entry.page);
            const text = t(entry.labelKey);
            const key = shown.indexOf(entry) + 1;
            button.querySelector('.anomalous-rail-label').textContent = t(entry.railKey || entry.labelKey);
            button.setAttribute('aria-label', text);
            button.dataset.ambTooltip = key > 0 ? t('shellRailKey', { name: text, key }) : text;
            button.dataset.ambTooltipPos = 'right';
        }
        syncCompact();
    };

    // The highlight is a pill behind the current entry's icon (the icon's own box, as its hover).
    const moveMarker = () => {
        const current = [...items.values()].find(button => button.classList.contains('active') && !button.hidden);
        marker.classList.toggle('is-shown', !!current);
        const mark = current?.querySelector('svg')?.getBoundingClientRect();
        if (!mark?.height) return;
        marker.style.translate = `0 ${current.offsetTop + mark.top - current.getBoundingClientRect().top}px`;
        marker.style.height = `${mark.height}px`;
    };

    // A short window first tightens the spacing, and only when that is not enough drops the labels under
    // the icons; the tooltips still name the entries.
    const over = () => root.clientHeight > 0 && root.scrollHeight > root.clientHeight + 1;
    const syncCompact = () => {
        root.classList.remove('is-tight', 'is-compact');
        if (over()) root.classList.add('is-tight');
        if (over()) root.classList.add('is-compact');
        moveMarker();
    };
    if (typeof ResizeObserver === 'function') new ResizeObserver(syncCompact).observe(root);

    const syncVoices = () => {
        items.get('voices').hidden = audioSep.hidden = !voicesShown();
        refreshLanguage();
    };
    syncVoices();
    void isTtsInstalled().then((answer) => {
        installed = answer;
        syncVoices();
    });

    return {
        root,
        foot,
        items,
        visiblePages,
        /** Lights the entry of `page`; none for a page without one (Current node, settings). */
        setActive(page) {
            for (const [key, button] of items) {
                const on = key === page;
                button.classList.toggle('active', on);
                if (on) button.setAttribute('aria-current', 'page');
                else button.removeAttribute('aria-current');
            }
            moveMarker();
        },
        /** A dot on an entry: something new there (the AI workbench while the AI works elsewhere). */
        setNews(page, on) {
            items.get(page)?.classList.toggle('has-news', Boolean(on));
        },
        /** Voices left out while the newcomer mode shows AMB as just installed (ui_review_console.js). */
        withholdVoices(on) {
            withheld = on;
            syncVoices();
        },
        refreshLanguage,
    };
}
