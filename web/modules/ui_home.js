/**
 * The home page: while it is not done, the getting-started list (ui_first_steps.js); the four everyday tasks, large,
 * each with its picture and line, the same four as the rail's own pages (models, with "+ Import models" beside it and
 * dropped model files imported; Model check; the gallery; workflows); one row to hand something to an AI, with which AI
 * app came last; one quiet footer line (that list again, help and feedback: the settings page's Help tab, star); and
 * the latest activity. Every other page is in the rail's More. Rendered again on each visit so text follows the language.
 */

import { dayLabel, timeLabel } from './activity_log.js';
import { openRepoPage } from './feedback.js';
import { translate as t } from './locales.js';
import { PAGE_ICONS } from './ui_shell_rail.js';
import { TOOL_ICONS } from './tool_registry.js';
import { renderRecentActivity } from './ui_activity.js';
import { fadeIn } from './ui_ai_art.js';
import { openConnectGuide } from './ui_ai_connect.js';
import { icon } from './ui_ai_icons.js';
import { readStarters } from './ui_ai_starter_cards.js';
import { openAiTask, renderRecentAiTasks } from './ui_ai_workbench.js';
import { button, el } from './ui_dom.js';
import { firstSteps, showFirstSteps } from './ui_first_steps.js';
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

/** "Let the AI do it": the row opens the box beside the canvas to say what; under its name, which AI app came last. */
function aiRow(owner) {
    const row = el('section', 'anomalous-home-ai');
    const open = button('anomalous-home-ai-open', t('aiStartTitle'), () => openAiTask(owner, null));
    const say = el('p', 'anomalous-home-ai-say', t('aiStartLead'));
    const app = button('anomalous-home-link', t('aiConnect'), () => openConnectGuide());
    row.append(icon('sparkle', 22), open, say, app);
    void readStarters().then((data) => {
        if (!data?.app) return;
        const { client, when, tools } = data.app;
        const short = tools === 'core' || tools === 'mine'; // such a list cannot take a task handed over here
        say.textContent = short ? t('aiStartShortList', { client }) : t('aiLastVisit', { client, when: `${dayLabel(when)} ${timeLabel(when)}` });
        say.classList.toggle('is-warn', short);
    });
    return row;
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
        firstSteps(owner), mains, aiRow(owner), homeFooter(owner));
    panel.replaceChildren(page);
    renderRecentActivity(owner, page);
    renderRecentAiTasks(owner, page);
}
