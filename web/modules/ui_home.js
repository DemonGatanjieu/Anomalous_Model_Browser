/**
 * The home page: the box to draw from, or to hand to an AI (ui_home_draw.js); while it is not done, the getting-started
 * list (ui_first_steps.js); the shelf of what the user has gathered (ui_home_shelf.js); one quiet footer line (that list
 * again, help and feedback: the settings page's Help tab, star); and the latest activity. Every other page is in the
 * rail's More. Rendered again on each visit so text follows the language.
 */

import { openRepoPage } from './feedback.js';
import { translate as t } from './locales.js';
import { renderRecentActivity } from './ui_activity.js';
import { renderRecentAiTasks } from './ui_ai_workbench.js';
import { button, el } from './ui_dom.js';
import { firstSteps, showFirstSteps } from './ui_first_steps.js';
import { homeDraw } from './ui_home_draw.js';
import { homeShelf } from './ui_home_shelf.js';
import { openSettingsPage } from './ui_settings_page.js';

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
    page.append(el('h1', 'anomalous-home-title', t('homeTitle')), el('p', 'anomalous-home-lead', t('homeLead')),
        homeDraw(owner), firstSteps(owner), homeShelf(owner), homeFooter(owner));
    // The lists at the bottom come a moment later. Until then the page is as tall as before, so coming back to Home from
    // further down does not land higher up.
    page.style.minHeight = `${panel.firstElementChild?.offsetHeight || 0}px`;
    panel.replaceChildren(page);
    void Promise.all([renderRecentActivity(owner, page), renderRecentAiTasks(owner, page)]).then(() => { page.style.minHeight = ''; });
}
