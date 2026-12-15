/**
 * The home page: first the four everyday tasks, large, each with its picture and line, the same four as the
 * rail's own pages (models, with "+ Import models" beside it and dropped model files imported; Model check;
 * the gallery; workflows); then "Let the AI do it", folded until opened (ui_ai_starters.js); then "More tools",
 * always open and only what the rail does not show already (canvas saves, combos, prompts, voices when
 * unpinned; "Run my preset" and the standard poses, which have no page); finally one quiet footer line (tour, help and feedback:
 * the settings page's Help tab, which holds what's new, report, suggest and diagnostics; star).
 * The first-run welcome card floats over the window when wanted (ui_first_run.js). Under the lead, one quiet line
 * offers the optional Rust fast engine while it is off on a system with an official build (not in the sandbox,
 * gone for good once closed): it asks this computer only. Rendered again on each visit so text follows the language.
 */

import { translate as t } from './locales.js';
import { PAGE_ICONS } from './ui_shell_rail.js';
import { TOOL_ICONS } from './tool_registry.js';
import { startSpotlightTour } from './ui_spotlight_tour.js';
import { renderRecentActivity } from './ui_activity.js';
import { renderRecentAiTasks } from './ui_ai_workbench.js';
import { openRepoPage } from './feedback.js';
import { renderFirstRun } from './ui_first_run.js';
import { openSettingsPage } from './ui_settings_page.js';
import { renderAiStarters } from './ui_ai_starters.js';
import { openPresetSheet } from './ui_ai_starter_sheet.js';
import { pickModelFiles } from './ui_model_import.js';
import { savesFromHome } from './ui_snapshot_bar.js';
import { fadeIn } from './ui_ai_art.js';
import { inSandbox } from './sandbox_mode.js';
import { openPosePicker } from './ui_pose_picker.js';

// One card per task: where it goes and its text (`homeCard<Name>Title` / `…Body`). The everyday four come
// first, large with their pictures; the rest sit under "More tools" unless the rail shows them already
// (`page`: pinned there, ui_shell_rail.js), Voices only when Anomalous_TTS is installed or Voices is pinned.
const MAIN_CARDS = Object.freeze([
    { name: 'Models', icon: PAGE_ICONS.models, open: owner => owner.goTo('models') },
    { name: 'Doctor', icon: TOOL_ICONS.DOCTOR, open: owner => owner.openDoctorPage() },
    { name: 'Gallery', icon: PAGE_ICONS.gallery, open: owner => owner.goTo('gallery') },
    { name: 'Recipes', icon: PAGE_ICONS.recipes, open: owner => owner.goTo('recipes') },
]);
const MORE_CARDS = Object.freeze([
    { name: 'Saves', page: 'saves', icon: PAGE_ICONS.saves, open: owner => void savesFromHome(owner) },
    { name: 'Combos', page: 'combos', icon: PAGE_ICONS.combos, open: owner => owner.goTo('combos') },
    { name: 'Prompts', page: 'prompts', icon: PAGE_ICONS.prompts, open: owner => owner.goTo('prompts') },
    { name: 'Preset', icon: PAGE_ICONS.presets, open: owner => void openPresetSheet(owner) },
    { name: 'Poses', page: 'poses', icon: PAGE_ICONS.poses, open: owner => openPosePicker(owner) },
    { name: 'Voices', page: 'voices', icon: PAGE_ICONS.script, open: owner => owner.goTo('script') },
]);
const ENGINE_HINT_KEY = 'anomalous_home_engine_hint_dismissed';
// The large cards' pictures (web/assets, 200 px flat spot illustrations), preloaded as the window opens.
export const HOME_ART = MAIN_CARDS.map(card => `home_${card.name.toLowerCase()}`);

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(className, label, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

function cardIcon(card) {
    const box = el('span', 'anomalous-home-card-icon');
    box.innerHTML = card.icon; // static markup only
    return box;
}

/** A large card's picture; its line icon if the picture is missing. */
function cardArt(card) {
    const img = el('img', 'anomalous-home-main-art');
    img.alt = '';
    img.decoding = 'async';
    img.onerror = () => img.replaceWith(cardIcon(card));
    img.src = new URL(`../assets/home_${card.name.toLowerCase()}.webp`, import.meta.url).href;
    return fadeIn(img);
}

/** A large card: the whole card opens its page (the button's ::after covers it); "+ Import models" sits above that. */
function mainCard(owner, card) {
    const node = el('div', 'anomalous-home-main');
    node.dataset.card = card.name.toLowerCase();
    node.append(cardArt(card), button('anomalous-home-main-open', t(`homeCard${card.name}Title`), () => card.open(owner)),
        el('p', 'anomalous-home-main-body', t(`homeCard${card.name}Body`)));
    if (card.name === 'Models') {
        const importer = button('anomalous-home-main-import', t('homeImportModels'), () => pickModelFiles(owner));
        importer.title = t('importChipTitle');
        node.append(importer);
    }
    return node;
}

function smallCard(owner, card) {
    const node = button('anomalous-home-card', '', () => card.open(owner));
    node.dataset.card = card.name.toLowerCase();
    node.title = t(`homeCard${card.name}Body`);
    node.append(cardIcon(card), el('span', 'anomalous-home-card-title', t(`homeCard${card.name}Title`)));
    return node;
}

/**
 * "More tools": always open (no fold to find them behind), and only the tools the rail does not show:
 * a page pinned there is one press away already, so it is not offered twice.
 */
function moreToolsSection(owner) {
    const onRail = card => card.page && card.page !== 'voices' && owner.rail.isPinned(card.page);
    const visible = MORE_CARDS.filter(card => !onRail(card)
        && (card.name !== 'Voices' || (owner.rail.voicesShown() && !owner.rail.isPinned('voices'))));
    const section = el('section', 'anomalous-home-more is-open');
    const head = el('div', 'anomalous-home-more-head');
    const title = el('h2', 'anomalous-home-more-title');
    const mark = el('span', 'anomalous-home-more-mark');
    mark.innerHTML = PAGE_ICONS.more; // static markup only
    mark.setAttribute('aria-hidden', 'true');
    title.append(mark, el('span', '', t('homeMoreTitle')));
    const cards = el('div', 'anomalous-home-cards');
    cards.append(...visible.map(card => smallCard(owner, card)));
    head.append(title);
    section.append(head, cards);
    return section;
}

/** Quiet single-line footer: the tour, help and feedback (the settings page's Help tab), the GitHub Star. */
function homeFooter(owner) {
    const footer = el('footer', 'anomalous-home-footer');
    const starBtn = button('anomalous-home-footer-link', t('starButton'), openRepoPage);
    starBtn.title = t('starHint');
    const help = button('anomalous-home-footer-link', t('settingsHelp'), () => openSettingsPage(owner, { tab: 'help' }));
    help.title = t('homeHelpHint');

    const items = [
        button('anomalous-home-footer-link', t('homeStartTour'), () => startSpotlightTour(owner)),
        help,
        starBtn,
    ];
    items.forEach((node, index) => {
        if (index > 0) {
            const dot = el('span', 'anomalous-home-footer-sep', '·');
            dot.setAttribute('aria-hidden', 'true');
            footer.append(dot);
        }
        footer.append(node);
    });
    return footer;
}

function engineHintClosed() {
    try { return localStorage.getItem(ENGINE_HINT_KEY) === '1'; } catch { return false; }
}

/** The fast engine line, once this computer says the engine is off and an official build fits this system. */
function engineHintLine(owner) {
    const line = el('div', 'anomalous-home-engine-hint');
    line.setAttribute('role', 'note');
    const go = button('anomalous-home-engine-hint-go', t('homeEngineHintGo'), () => openSettingsPage(owner, { tab: 'models', section: 'engine' }));
    go.title = t('homeEngineHintGoHint');
    const close = button('anomalous-home-engine-hint-close', '×', () => {
        try { localStorage.setItem(ENGINE_HINT_KEY, '1'); } catch { /* hidden for this visit only */ }
        line.remove();
    });
    close.title = t('homeEngineHintClose');
    close.setAttribute('aria-label', t('homeEngineHintClose'));
    line.append(el('span', 'anomalous-home-engine-hint-words', t('homeEngineHint')), go, close);
    return line;
}

/** Asks this computer whether the optional engine runs (evolution health, never online); offers it under `lead`. */
async function offerEngine(owner, lead) {
    if (inSandbox() || engineHintClosed()) return;
    let health = null;
    try {
        const res = await fetch('/anomalous/evolution/health');
        if (res.ok) health = await res.json();
    } catch {
        return; // no answer: the home page stays as it is, nothing to say
    }
    if (!lead.isConnected || health?.available !== false || !health.platform || inSandbox() || engineHintClosed()) return;
    lead.after(engineHintLine(owner));
}

export function renderHome(owner, panel) {
    const page = el('div', 'anomalous-home');
    const lead = el('p', 'anomalous-home-lead', t('homeLead'));
    page.append(el('h1', 'anomalous-home-title', t('homeTitle')), lead);

    const mains = el('div', 'anomalous-home-mains');
    mains.append(...MAIN_CARDS.map(card => mainCard(owner, card)));
    // "Let the AI do it" sits right below the primary cards; "More tools" under it.
    const slot = el('div', 'anomalous-home-ai-slot');
    const moreSection = moreToolsSection(owner);

    page.append(mains, slot, moreSection, homeFooter(owner));
    panel.replaceChildren(page);
    void renderFirstRun(owner);
    renderAiStarters(owner, slot, moreSection);
    renderRecentActivity(owner, page);
    renderRecentAiTasks(owner, page);
    void offerEngine(owner, lead);
}
