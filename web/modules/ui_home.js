/**
 * The home page: the box to draw from, or to hand to an AI (ui_home_draw.js); while it is not done, the getting-started
 * list (ui_first_steps.js); the four everyday tasks, large, each with its picture and line, the same four as the rail's
 * own pages (models, with "+ Import models" beside it and dropped model files imported; Model check; the gallery;
 * workflows); one quiet footer line (that list again, help and feedback: the settings page's Help tab, star); and
 * the latest activity. Every other page is in the rail's More. Rendered again on each visit so text follows the language.
 */

import { openRepoPage } from './feedback.js';
import { translate as t } from './locales.js';
import { PAGE_ICONS } from './ui_shell_rail.js';
import { TOOL_ICONS } from './tool_registry.js';
import { renderRecentActivity } from './ui_activity.js';
import { fadeIn } from './ui_ai_art.js';
import { renderRecentAiTasks } from './ui_ai_workbench.js';
import { button, el } from './ui_dom.js';
import { firstSteps, showFirstSteps } from './ui_first_steps.js';
import { homeDraw } from './ui_home_draw.js';
import { pickModelFiles } from './ui_model_import.js';
import { openSettingsPage } from './ui_settings_page.js';

// One card per task: where it goes and its text (`homeCard<Name>Title` / `…Body`).
const MAIN_CARDS = Object.freeze([
    { name: 'Models', icon: PAGE_ICONS.models, open: owner => owner.goTo('models') },
    { name: 'Doctor', icon: TOOL_ICONS.DOCTOR, open: owner => owner.openDoctorPage() },
    { name: 'Gallery', icon: PAGE_ICONS.gallery, open: owner => owner.goTo('gallery') },
    { name: 'Recipes', icon: PAGE_ICONS.recipes, open: owner => owner.goTo('recipes') },
]);
// The large cards' pictures (web/assets, 200 px flat spot illustrations), preloaded as the window opens.
export const HOME_ART = MAIN_CARDS.map(card => `home_${card.name.toLowerCase()}`);

/** A large card's picture; its line icon if the picture is missing. */
function cardArt(card) {
    const img = el('img', 'anomalous-home-main-art');
    img.alt = '';
    img.decoding = 'async';
    img.onerror = () => {
        const box = el('span', 'anomalous-home-card-icon');
        box.innerHTML = card.icon; // static markup only
        img.replaceWith(box);
    };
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

/** Quiet single-line footer: the getting-started list again, help and feedback, the GitHub Star. */
function homeFooter(owner) {
    const footer = el('footer', 'anomalous-home-footer');
    const star = button('anomalous-home-footer-link', t('starButton'), openRepoPage);
    star.title = t('starHint');
    const help = button('anomalous-home-footer-link', t('settingsHelp'), () => openSettingsPage(owner, { tab: 'help' }));
    help.title = t('homeHelpHint');
    [button('anomalous-home-footer-link', t('firstStepsTitle'), () => void showFirstSteps(owner)), help, star].forEach((node, index) => {
        if (index) {
            const dot = el('span', 'anomalous-home-footer-sep', '·');
            dot.setAttribute('aria-hidden', 'true');
            footer.append(dot);
        }
        footer.append(node);
    });
    return footer;
}

export function renderHome(owner, panel) {
    const page = el('div', 'anomalous-home');
    const mains = el('div', 'anomalous-home-mains');
    mains.append(...MAIN_CARDS.map(card => mainCard(owner, card)));
    page.append(el('h1', 'anomalous-home-title', t('homeTitle')), el('p', 'anomalous-home-lead', t('homeLead')),
        homeDraw(owner), firstSteps(owner), mains, homeFooter(owner));
    panel.replaceChildren(page);
    renderRecentActivity(owner, page);
    renderRecentAiTasks(owner, page);
}
