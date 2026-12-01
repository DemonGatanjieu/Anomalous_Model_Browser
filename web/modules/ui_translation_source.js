/**
 * The translation source pill at the foot of Prompt Studio's boxes (ui_prompt_workbench.js): which provider translates
 * prompts, in plain words (never a provider's logo); in Auto, once something was translated, which one did it;
 * a fall back or a failure is marked, its reason under the pointer. Pressed: a short menu to choose Auto
 * (DeepL, then Google, then MyMemory), DeepL, Google Translate (free) or MyMemory (free), remembered in this
 * browser (translation_provider.js). DeepL without a key says so and can't be chosen; "Fill in the key" beside
 * it and "Manage translation keys" at the foot open Settings -> Workflows & Tools -> Translation at the DeepL
 * key's box. The menu opens below the pill, or above it when there is no room below. Also the words for a failed
 * translation, for the places that translate.
 */

import { translate as t } from './locales.js';
import { TRANSLATION_PROVIDERS, onTranslationSource, setTranslationProvider, sourceState, translationProvider } from './translation_provider.js';

const NAMES = { auto: 'translateSourceAuto', deepl: 'translateSourceDeepl', google: 'translateSourceGoogle', mymemory: 'translateSourceMymemory' };
const REASONS = { no_key: 'translateWhyNoKey', bad_key: 'settingsDeeplBadKey', quota: 'settingsDeeplQuota', busy: 'settingsDeeplBusy',
    unsupported_language: 'translateWhyLanguage' };
const MENU_WIDTH = 340; // keep in step with .anomalous-ts-menu
let menus = 0;

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

/** A provider's name as the pill and the menu say it. */
export function providerName(provider) {
    return t(NAMES[provider] || NAMES.auto);
}

const reason = code => t(REASONS[code] || 'translateWhyFailed');

/** A failed translation (translation_service.js) for a toast: the provider and why, else the plain failure. */
export function translationFailedText(result) {
    return result?.engine ? t('translateFailedToast', { name: providerName(result.engine), why: reason(result.code) })
        : t('promptStudioTranslateFailed');
}

/** The pill's words and the line under the pointer (sourceState). */
function words(state) {
    const name = state.engine ? providerName(state.engine) : '';
    const shown = state.provider !== 'auto' ? providerName(state.provider)
        : state.engine ? t('translateSourceAutoBy', { name }) : providerName('auto');
    if (state.state === 'failed') {
        return { shown, tip: state.engine ? t('translateFailedTip', { name, why: reason(state.code) }) : t('translateAllFailedTip') };
    }
    if (state.state === 'fell_back') return { shown, tip: t('translateSourceFellBack', { why: reason(state.code), name }) };
    if (state.provider !== 'auto') return { shown, tip: t('translateSourceOnlyTip', { name: providerName(state.provider) }) };
    return { shown, tip: state.engine ? t('translateSourceAutoByTip', { name }) : t('translateSourceAutoTip') };
}

/** Settings -> Workflows & Tools -> Translation, at the DeepL key's box (ui_settings_translation.js). */
async function openKeys(owner) {
    const { openSettingsPage } = await import('./ui_settings_page.js');
    if (!owner?.modal?.classList.contains('visible')) owner?.show?.();
    openSettingsPage(owner, { tab: 'tools', section: 'prompts', focus: 'deepl-key' });
}

/** The pill, with its menu right after it (a popover: above the page, light-dismissed); `scope` ends it. */
export function createTranslationSource({ owner, scope }) {
    const box = el('span', 'anomalous-ts');
    const pill = el('button', 'anomalous-ts-pill');
    pill.type = 'button';
    pill.setAttribute('aria-haspopup', 'menu');
    pill.setAttribute('aria-expanded', 'false');
    const name = el('span', 'anomalous-ts-name');
    pill.append(el('span', 'anomalous-ts-label', t('translatePillLabel')), name);
    const menu = el('div', 'anomalous-ts-menu');
    menu.id = `anomalous-ts-menu-${++menus}`;
    menu.popover = 'auto';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', t('translateMenuTitle'));
    menu.dataset.anomalousEscape = '1'; // while open, the browser window's Esc leaves it to the menu (ui_browser_navigation.js)
    pill.popoverTargetElement = menu;
    pill.setAttribute('aria-controls', menu.id);
    box.append(pill, menu);

    let hasKey = null; // whether a DeepL key is saved; asked each time the menu opens
    let byKeyboard = false;
    const draw = () => {
        const state = sourceState(translationProvider());
        const said = words(state);
        name.textContent = said.shown;
        pill.title = said.tip;
        pill.classList.toggle('is-bad', state.state === 'failed');
        pill.classList.toggle('is-fell-back', state.state === 'fell_back');
    };

    const item = (className, text, onClick) => {
        const node = el('button', className, text);
        node.type = 'button';
        node.setAttribute('role', 'menuitem');
        node.onclick = onClick;
        return node;
    };
    const toKeys = () => {
        menu.hidePopover();
        void openKeys(owner);
    };
    function fill() {
        const current = translationProvider();
        const rows = TRANSLATION_PROVIDERS.map(provider => {
            const row = el('div', 'anomalous-ts-row');
            const locked = provider === 'deepl' && hasKey === false && current !== 'deepl';
            const choice = item('anomalous-ts-choice', '', () => {
                if (locked) { toKeys(); return; }
                setTranslationProvider(provider);
                menu.hidePopover();
            });
            choice.setAttribute('role', 'menuitemradio');
            choice.setAttribute('aria-checked', String(provider === current));
            choice.append(el('span', 'anomalous-ts-check'),
                el('span', 'anomalous-ts-choice-name', provider === 'auto' ? t('translateChoiceAuto') : providerName(provider)));
            row.append(choice);
            if (provider === 'deepl' && hasKey !== null) {
                choice.append(el('span', `anomalous-ts-key ${hasKey ? 'is-on' : 'is-off'}`, t(hasKey ? 'translateDeeplKeySet' : 'translateDeeplNoKey')));
                if (locked) {
                    choice.classList.add('is-locked');
                    choice.title = t('translateDeeplNeedsKey');
                }
                if (!hasKey) row.append(item('anomalous-ts-link', t('translateDeeplFillKey'), toKeys));
            }
            return row;
        });
        const focused = menu.contains(document.activeElement) ? [...menu.querySelectorAll('button')].indexOf(document.activeElement) : -1;
        menu.replaceChildren(el('div', 'anomalous-ts-title', t('translateMenuTitle')), ...rows, el('div', 'anomalous-ts-sep'),
            item('anomalous-ts-link is-foot', t('translateManageKeys'), toKeys));
        if (focused >= 0) menu.querySelectorAll('button')[focused]?.focus();
    }

    pill.addEventListener('click', event => { byKeyboard = event.detail === 0; });
    menu.addEventListener('beforetoggle', event => {
        if (event.newState !== 'open') return;
        fill();
        const at = pill.getBoundingClientRect();
        const width = Math.min(MENU_WIDTH, window.innerWidth - 16);
        menu.style.width = `${width}px`;
        menu.style.left = `${Math.max(8, Math.min(at.right - width, window.innerWidth - 8 - width))}px`;
        const below = window.innerHeight - at.bottom - 16;
        const up = below < 280 && at.top > below; // at the foot of the column: above the pill
        menu.style.top = up ? 'auto' : `${Math.round(at.bottom + 6)}px`;
        menu.style.bottom = up ? `${Math.round(window.innerHeight - at.top + 6)}px` : 'auto';
        menu.style.maxHeight = `${Math.max(160, up ? at.top - 16 : below)}px`;
        fetch('/anomalous/config').then(res => res.json()).then(config => {
            hasKey = Boolean(config.has_deepl_key);
            if (menu.matches(':popover-open')) fill();
        }).catch(() => { /* the key's state stays unsaid */ });
    });
    // Esc closes the menu only: before the window's and the drawer's own Esc (which would close them) hear it.
    const onEscape = (event) => {
        if (event.key !== 'Escape' || !menu.matches(':popover-open')) return;
        event.stopImmediatePropagation();
        menu.hidePopover();
    };
    menu.addEventListener('toggle', event => {
        const open = event.newState === 'open';
        pill.setAttribute('aria-expanded', String(open));
        pill.classList.toggle('is-open', open);
        if (open) window.addEventListener('keydown', onEscape, true);
        else window.removeEventListener('keydown', onEscape, true);
        if (open && byKeyboard) menu.querySelector('[aria-checked="true"]')?.focus();
    });
    menu.addEventListener('keydown', event => {
        const items = [...menu.querySelectorAll('button')];
        const at = items.indexOf(document.activeElement);
        const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        items[(to + items.length) % items.length]?.focus();
    });
    menu.addEventListener('focusout', event => {
        if (menu.matches(':popover-open') && !menu.contains(event.relatedTarget) && event.relatedTarget !== pill && event.relatedTarget) menu.hidePopover();
    });

    draw();
    const stop = onTranslationSource(() => {
        draw();
        if (menu.matches(':popover-open')) fill();
    });
    scope?.signal?.addEventListener('abort', () => {
        stop();
        window.removeEventListener('keydown', onEscape, true);
        if (menu.matches(':popover-open')) menu.hidePopover();
    }, { once: true });
    return box;
}
