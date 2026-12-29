/**
 * The keep menu of an output image (the star on gallery cards, Keep in the image
 * workbench): its whole workflow (Workflows page), its combo (Combos page) or its prompts
 * (saved prompts, in Prompt Studio), each row saying where it goes; one kept already shows ✓ and
 * opens it, and its Remove moves what was kept to the Recycle Bin after a confirmation. The last row makes a
 * character, a style or a scene of the Characters page of it, as many as the user likes (ui_cast_make.js).
 * Keeping runs recipe_save.js / image_keep.js and says what happened in a toast with Open
 * (also without the menu, keepPictureAs: a job sheet frame's chosen picture).
 */

import { translate as t } from './locales.js';
import { anomalousAlert, anomalousConfirm } from './ui_dialog.js';
import { el, jsonResponse } from './ui_dom.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { showKeptComboToast } from './ui_kept_toast.js';
import { keepImageAsRecipe } from './recipe_save.js';
import { keepImageAsCombo, keepImagePrompts, keptKey, loadKeptImages } from './image_keep.js';
import { showSavedPrompt } from './ui_prompt_source_deck.js';
import { makeCard } from './ui_cast_make.js';

const NO_WORKFLOW = 'Image has no reusable UI workflow'; // the inspect route's message

// Line drawings in the text colour: a node graph, stacked layers, lines of text.
const svg = body => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const KINDS = Object.freeze([
    { kind: 'recipe', icon: svg('<rect x="1.75" y="2.25" width="4.5" height="4" rx="1"/><rect x="9.75" y="2.25" width="4.5" height="4" rx="1"/><rect x="5.75" y="9.75" width="4.5" height="4" rx="1"/><path d="M4 6.25v1.5c0 .55.45 1 1 1h.75M12 6.25v1.5c0 .55-.45 1-1 1h-.75"/>'), keep: keepImageAsRecipe, open: (owner, item) => owner.openRecipeByFilename(item.filename), remove: '/anomalous/delete_recipe' },
    { kind: 'combo', icon: svg('<path d="M8 1.75 14.25 5 8 8.25 1.75 5Z"/><path d="m1.75 8 6.25 3.25L14.25 8M1.75 11 8 14.25 14.25 11"/>'), keep: keepImageAsCombo, open: (owner, item) => owner.openComboByFilename(item.filename), remove: '/anomalous/delete_notebook' },
    { kind: 'prompt', icon: svg('<path d="M2.5 4h11M2.5 8h11M2.5 12h6.5"/>'), keep: keepImagePrompts, open: (owner, item) => { showSavedPrompt(item?.filename); return owner.openPromptStudio(); }, remove: '/anomalous/delete_material' },
]);

const CARD_ICON = svg('<rect x="2.25" y="1.75" width="11.5" height="12.5" rx="1.5"/><circle cx="8" cy="6" r="1.75"/><path d="M4.75 11.75c.4-1.6 1.6-2.5 3.25-2.5s2.85.9 3.25 2.5"/>');

let closeOpenMenu = null;

/** Under the anchor, or above it when there is no room below; inside the window. */
function place(menu, anchor) {
    const box = anchor.getBoundingClientRect();
    const { width, height } = menu.getBoundingClientRect();
    const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8));
    const below = box.bottom + 6;
    menu.style.left = `${left}px`;
    const top = below + height > window.innerHeight - 8 ? box.top - height - 6 : below;
    menu.style.top = `${Math.max(8, Math.min(top, window.innerHeight - height - 8))}px`;
}

/** The models a new combo names that this computer lacks: kept by the picture's name (nodes), or left out. */
const missingWords = result => t(result.missingKept ? 'keepComboMissingNamed' : 'keepComboMissing', { count: result.missing.length });

function keptMessage(spec, result) {
    if (result.existed) return t('keepExisted', { name: result.name });
    const message = t(`keptAs_${spec.kind}`, { name: result.name });
    if (result.presetUnconfirmed) return message + ' ' + t('keepPresetUnconfirmed');
    return result.missing?.length ? `${message} ${missingWords(result)}` : message;
}

async function keep(owner, spec, sourceImage, kept, { name, onKept, beforeOpen, outputSelections }) {
    try {
        const result = await spec.keep(sourceImage, { name, outputSelections });
        if (result.empty) {
            await anomalousAlert(t('keepNoPrompt'));
            return;
        }
        kept[spec.kind] = { filename: result.filename, name: result.name };
        onKept?.(kept);
        const openKept = () => {
            beforeOpen?.();
            spec.open(owner, kept[spec.kind]);
        };
        // A new combo's name is a guess (image_keep.js comboTitle): it can be renamed right here.
        if (spec.kind === 'combo' && !result.existed) {
            const missing = result.missing?.length ? missingWords(result) : '';
            showKeptComboToast(sourceImage, kept.combo, {
                message: [t('keptAs_comboShort'), missing].filter(Boolean).join(' '),
                onRenamed: (name) => {
                    kept.combo = { ...kept.combo, name };
                    onKept?.(kept);
                },
                onOpen: openKept,
            });
            return;
        }
        showWorkbenchToast(keptMessage(spec, result), { label: t('keepOpen'), run: openKept });
    } catch (error) {
        console.error(`[AMB] Could not keep the image as ${spec.kind}:`, error);
        const cause = error?.message;
        await anomalousAlert(t(cause === 'output_selection_changed' ? 'keepSelectionExpired' :
            cause === NO_WORKFLOW ? 'keepNoWorkflow' : 'keepFailed'));
    }
}

/** Un-keeps `item`: what was kept as `spec` goes to the Recycle Bin, after asking. */
async function unkeep(spec, kept, item, { onKept }) {
    const what = t(`keepNoun_${spec.kind}`);
    if (!await anomalousConfirm(t('keepRemoveConfirm', { what, name: item.name }), t('keepRemove'), { okLabel: t('keepRemove') })) return;
    try {
        const response = await fetch(spec.remove, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: item.filename }),
        });
        const payload = await jsonResponse(response, 'remove kept');
        if (payload.status !== 'success') throw new Error(payload.message || 'remove kept');
        kept[spec.kind] = null;
        onKept?.(kept);
        showWorkbenchToast(t('keepRemoved', { what, name: item.name }));
    } catch (error) {
        console.error(`[AMB] Could not remove the kept ${spec.kind}:`, error);
        await anomalousAlert(t('keepRemoveFailed'));
    }
}

/** Keeps `sourceImage` as `kind` ('recipe', 'combo' or 'prompt') as the menu's row does, saying so in a toast; `name`: what to call it. */
export function keepPictureAs(owner, kind, sourceImage, { name = '' } = {}) {
    return keep(owner, KINDS.find(spec => spec.kind === kind), sourceImage, {}, { name });
}

/** Closes the menu that is open, if any. */
export function closeKeepMenu() {
    closeOpenMenu?.();
}

/**
 * Opens the menu at `anchor` for `sourceImage`. `name`: what to call what is kept (else the
 * image's suggested name); `onKept(kept)` gets the image's { recipe, combo, prompt } after a
 * keep; `beforeOpen()` runs before something kept is opened (the workbench closes itself).
 */
export async function openKeepMenu(owner, anchor, sourceImage, options = {}) {
    closeKeepMenu();
    const menu = el('div', 'anomalous-keep-menu');
    menu.setAttribute('role', 'group');
    menu.setAttribute('aria-label', t('keepMenuTitle'));
    menu.dataset.anomalousEscape = '';
    anchor.setAttribute('aria-expanded', 'true');
    menu.append(el('p', 'anomalous-keep-menu-title', t('keepMenuTitle')), el('p', 'anomalous-keep-menu-wait', t('loading')));
    document.body.append(menu);
    place(menu, anchor);

    const onPointer = (event) => {
        if (!menu.contains(event.target) && !anchor.contains(event.target)) close();
    };
    let layoutFrame = 0;
    const reanchor = event => {
        if (layoutFrame || (event.type === 'scroll' && menu.contains(event.target))) return;
        layoutFrame = requestAnimationFrame(() => {
            layoutFrame = 0;
            if (anchor.isConnected && anchor.getClientRects().length) place(menu, anchor);
            else close();
        });
    };
    const onKey = (event) => {
        if (event.key === 'Escape') {
            event.stopImmediatePropagation();
            close();
            anchor.focus({ preventScroll: true });
            return;
        }
        if (!menu.contains(event.target) || !event.target.matches('.anomalous-keep-row')) return;
        const rows = [...menu.querySelectorAll('.anomalous-keep-row')];
        const index = rows.indexOf(event.target);
        let next;
        switch (event.key) {
            case 'ArrowDown': next = (index + 1) % rows.length; break;
            case 'ArrowUp': next = (index + rows.length - 1) % rows.length; break;
            case 'Home': next = 0; break;
            case 'End': next = rows.length - 1; break;
            default: return;
        }
        event.preventDefault();
        event.stopPropagation();
        rows[next].focus();
    };
    const close = () => {
        menu.remove();
        anchor.setAttribute('aria-expanded', 'false');
        options.signal?.removeEventListener('abort', close);
        cancelAnimationFrame(layoutFrame);
        window.removeEventListener('resize', reanchor);
        window.removeEventListener('scroll', reanchor, true);
        window.removeEventListener('pointerdown', onPointer, true);
        window.removeEventListener('keydown', onKey, true);
        if (closeOpenMenu === close) closeOpenMenu = null;
    };
    window.addEventListener('resize', reanchor);
    window.addEventListener('scroll', reanchor, true);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onKey, true);
    closeOpenMenu = close;
    options.signal?.addEventListener('abort', close, { once: true });

    let kept = {};
    try {
        kept = (await loadKeptImages(options.signal, sourceImage)).get(keptKey(sourceImage)) || {};
    } catch (error) {
        if (closeOpenMenu !== close) return;
        console.warn('[AMB] Could not read what this image was kept as:', error);
        menu.querySelector('.anomalous-keep-menu-wait').textContent = t('keepLookupFailed');
        const retry = el('button', 'anomalous-keep-row', t('refresh'));
        retry.type = 'button';
        retry.onclick = () => openKeepMenu(owner, anchor, sourceImage, options);
        menu.append(retry);
        retry.focus();
        place(menu, anchor);
        return;
    }
    if (closeOpenMenu !== close) return;
    kept = { recipe: kept.recipe || null, combo: kept.combo || null, prompt: kept.prompt || null };
    menu.querySelector('.anomalous-keep-menu-wait')?.remove();
    for (const spec of KINDS) {
        const item = kept[spec.kind];
        const row = el('button', `anomalous-keep-row${item ? ' is-kept' : ''}`);
        row.type = 'button';
        const copy = el('span', 'anomalous-keep-row-copy');
        copy.append(el('strong', '', t(`keepAs_${spec.kind}`)),
            el('span', '', item ? t('keepKeptAs', { name: item.name }) : t(`keepAs_${spec.kind}Hint`)));
        const icon = el('span', 'anomalous-keep-row-icon');
        icon.innerHTML = spec.icon; // static markup only
        row.append(icon, copy, el('span', 'anomalous-keep-row-mark', item ? '✓' : ''));
        let usePicks;
        const picks = spec.kind === 'recipe' ? options.outputSelections : spec.kind === 'combo' ? options.comboSelections : null;
        if (!item && picks?.length) {
            const label = el('label', 'amb-keep-verified');
            usePicks = document.createElement('input');
            usePicks.type = 'checkbox';
            usePicks.checked = true;
            label.append(usePicks, el('span', '', t('keepVerifiedPaths', { count: picks.length })));
            const hint = copy.lastElementChild;
            const update = () => {
                const paths = picks.map(pick => pick.rel);
                hint.classList.toggle('amb-keep-paths', usePicks.checked);
                hint.textContent = usePicks.checked ? paths.slice(0, 2).join(' · ') + (paths.length > 2 ? ' …' : '') : t(spec.kind === 'combo' ? 'keepComboDefaultPaths' : 'keepOriginalPaths');
                hint.title = usePicks.checked ? paths.join('\n') : hint.textContent;
            };
            usePicks.onchange = update;
            update();
            menu.append(row, label);
        }
        row.onclick = () => {
            close();
            if (!item) {
                void keep(owner, spec, sourceImage, kept, { ...options, outputSelections: usePicks?.checked ? picks : [] });
                return;
            }
            options.beforeOpen?.();
            spec.open(owner, item);
        };
        if (!item) {
            if (!usePicks) menu.append(row);
            continue;
        }
        const line = el('div', 'anomalous-keep-line');
        const remove = el('button', 'anomalous-keep-remove', t('keepRemove'));
        remove.type = 'button';
        remove.title = t('keepRemoveHint');
        remove.onclick = () => {
            close();
            void unkeep(spec, kept, item, options);
        };
        line.append(row, remove);
        menu.append(line);
    }
    const card = el('button', 'anomalous-keep-row');
    card.type = 'button';
    const copy = el('span', 'anomalous-keep-row-copy');
    copy.append(el('strong', '', t('keepAs_card')), el('span', '', t('keepAs_cardHint')));
    const icon = el('span', 'anomalous-keep-row-icon');
    icon.innerHTML = CARD_ICON; // static markup only
    card.append(icon, copy, el('span', 'anomalous-keep-row-mark'));
    card.onclick = () => {
        close();
        makeCard({ picture: { image: sourceImage }, choose: true, made: ({ filename, name }) => showWorkbenchToast(t('castMade_toast', { name }), { label: t('keepOpen'), run() {
            options.beforeOpen?.();
            void owner.openComboByFilename(filename);
        } }) });
    };
    menu.append(card);
    place(menu, anchor);
    menu.querySelector('.anomalous-keep-row')?.focus({ preventScroll: true });
}
