/**
 * Models page display customization (state in model_display_prefs.js):
 * - A compact 「显示」 / Display button at the right end of `.anomalous-model-bases` opening an
 *   anchored floating popover (`ui_float_pop.js`) with 4 live controls:
 *     1. Top tag bar (`auto` / `show` / `hide`)
 *     2. Base model bar (`true` / `false`)
 *     3. Card filename subtitle (`true` / `false`)
 *     4. Card badges (`always` / `hover` / `hide`)
 * - Card display toggles apply immediately via `data-amb-card-*` attributes on `#anomalous-grid`.
 * - The exact same 4 controls also mount in Settings -> Look & Interaction via `modelDisplaySettingsGroup`.
 */

import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { scanIcon } from './scan_icons.js';
import { openFloat } from './ui_float_pop.js';
import {
    CARD_BADGE_MODES, TAG_BAR_MODES,
    hasCustomModelDisplay, modelDisplayPrefs, resetModelDisplayPrefs, setModelDisplayPrefs,
} from './model_display_prefs.js';

/** Applies card-level display preferences to `#anomalous-grid` without rebuilding cards. */
export function applyModelDisplayAttrs(grid, prefs = modelDisplayPrefs()) {
    if (!grid) return;
    if (prefs.cardFilename) delete grid.dataset.ambCardFilename;
    else grid.dataset.ambCardFilename = 'hide';
    if (prefs.cardBadges === 'always') delete grid.dataset.ambCardBadges;
    else grid.dataset.ambCardBadges = prefs.cardBadges;
}

/** Updates the live 「显示」 button's pressed/custom state in place. */
export function syncModelDisplayButton(grid, prefs = modelDisplayPrefs()) {
    const btn = grid?.querySelector?.('.anomalous-model-display-btn');
    if (!btn) return;
    const custom = hasCustomModelDisplay(prefs);
    btn.setAttribute('aria-pressed', String(custom));
    if (custom) btn.dataset.custom = 'true';
    else delete btn.dataset.custom;
}

function buildToggleRow(parent, { labelKey, helpKey, onChange }) {
    const wrap = text(parent, 'label', '', 'amb-mdisplay-row');
    const copy = text(wrap, 'span', '', 'amb-mdisplay-copy');
    text(copy, 'span', t(labelKey), 'amb-mdisplay-row-title');
    if (helpKey) text(copy, 'small', t(helpKey), 'amb-mdisplay-hint');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'anomalous-scan-switch';
    input.onchange = () => onChange(input.checked);
    wrap.appendChild(input);
    return input;
}

function openModelDisplayPop(anchor, owner) {
    const scope = new AbortController();
    let suppressReopen = false;
    let closedByEsc = false;

    const closeHandle = openFloat(anchor, (pop, close) => {
        window.addEventListener('pointerdown', event => {
            if (event.target?.closest?.('.anomalous-model-display-btn')) suppressReopen = true;
        }, { capture: true, signal: scope.signal });
        window.addEventListener('keydown', event => {
            if (event.key === 'Escape') closedByEsc = true;
        }, { capture: true, signal: scope.signal });

        const head = text(pop, 'div', '', 'amb-mfilter-head');
        text(head, 'b', t('modelDisplayTitle'));

        // 1. Top tag bar (auto / show / hide)
        const tagSec = text(pop, 'section', '', 'amb-mfilter-sec');
        text(tagSec, 'span', t('modelDisplayTagLabel'), 'amb-mfilter-label');
        const tagSeg = text(tagSec, 'div', '', 'amb-mdisplay-seg');
        tagSeg.setAttribute('role', 'radiogroup');
        tagSeg.setAttribute('aria-label', t('modelDisplayTagLabel'));
        const tagBtns = new Map();
        for (const mode of TAG_BAR_MODES) {
            const btn = text(tagSeg, 'button', t('modelDisplayTag_' + mode), 'amb-mfilter-seg-btn');
            btn.type = 'button';
            btn.dataset.tagMode = mode;
            btn.setAttribute('role', 'radio');
            btn.onclick = () => {
                if (mode === 'hide') owner.modelTagSelection?.clear();
                setModelDisplayPrefs({ tagBar: mode });
                sync();
            };
            tagBtns.set(mode, btn);
        }
        const tagHint = text(tagSec, 'small', '', 'amb-mdisplay-hint');

        // 2. Base model bar (show / hide)
        const baseInput = buildToggleRow(pop, {
            labelKey: 'modelDisplayBaseLabel',
            helpKey: 'modelDisplayBaseHelp',
            onChange: checked => {
                if (!checked) owner.modelBase = null;
                setModelDisplayPrefs({ baseBar: checked });
                sync();
            },
        });
        baseInput.dataset.displayPref = 'baseBar';

        // 3. Card filename subtitle (show / hide)
        const fileInput = buildToggleRow(pop, {
            labelKey: 'modelDisplayFilenameLabel',
            helpKey: 'modelDisplayFilenameHelp',
            onChange: checked => {
                setModelDisplayPrefs({ cardFilename: checked });
                sync();
            },
        });
        fileInput.dataset.displayPref = 'cardFilename';

        // 4. Card badges (always / hover / hide)
        const badgeSec = text(pop, 'section', '', 'amb-mfilter-sec');
        text(badgeSec, 'span', t('modelDisplayBadgesLabel'), 'amb-mfilter-label');
        const badgeSeg = text(badgeSec, 'div', '', 'amb-mdisplay-seg');
        badgeSeg.setAttribute('role', 'radiogroup');
        badgeSeg.setAttribute('aria-label', t('modelDisplayBadgesLabel'));
        const badgeBtns = new Map();
        for (const mode of CARD_BADGE_MODES) {
            const btn = text(badgeSeg, 'button', t('modelDisplayBadge_' + mode), 'amb-mfilter-seg-btn');
            btn.type = 'button';
            btn.dataset.badgeMode = mode;
            btn.setAttribute('role', 'radio');
            btn.onclick = () => {
                setModelDisplayPrefs({ cardBadges: mode });
                sync();
            };
            badgeBtns.set(mode, btn);
        }
        text(badgeSec, 'small', t('modelDisplayBadgesHelp'), 'amb-mdisplay-hint');

        // Footer: synced hint + reset
        const foot = text(pop, 'div', '', 'amb-mfilter-foot');
        text(foot, 'span', t('modelDisplaySyncNote'), 'amb-mfilter-count');
        const resetBtn = text(foot, 'button', t('modelDisplayReset'), 'amb-mfilter-reset');
        resetBtn.type = 'button';
        resetBtn.onclick = () => {
            resetModelDisplayPrefs();
            sync();
        };

        function sync() {
            const prefs = modelDisplayPrefs();
            for (const [mode, btn] of tagBtns) {
                btn.setAttribute('aria-checked', String(prefs.tagBar === mode));
            }
            tagHint.textContent = t('modelDisplayTagHint_' + prefs.tagBar);
            baseInput.checked = prefs.baseBar;
            fileInput.checked = prefs.cardFilename;
            for (const [mode, btn] of badgeBtns) {
                btn.setAttribute('aria-checked', String(prefs.cardBadges === mode));
            }
            resetBtn.disabled = !hasCustomModelDisplay(prefs);
        }

        owner._modelDisplayPop = { sync, close };
        sync();
    }, {
        className: 'amb-mdisplay-pop',
        role: 'dialog',
        label: t('modelDisplayTitle'),
        onClose: () => {
            scope.abort();
            owner._modelDisplayPop = null;
            const liveBtn = owner.grid?.querySelector('.anomalous-model-display-btn');
            liveBtn?.setAttribute('aria-expanded', 'false');
            if (closedByEsc && !anchor.isConnected) liveBtn?.focus({ preventScroll: true });
            if (suppressReopen) {
                owner._modelDisplayClosedAt = performance.now();
                suppressReopen = false;
            }
        },
    });
    return closeHandle;
}

/** Trigger button at the right end of `.anomalous-model-bases` (after File names). */
export function modelDisplayButton(owner) {
    const prefs = modelDisplayPrefs();
    const custom = hasCustomModelDisplay(prefs);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'anomalous-model-icon-btn anomalous-model-display-btn has-label';
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', String(Boolean(owner._modelDisplayPop)));
    btn.setAttribute('aria-pressed', String(custom));
    btn.setAttribute('aria-label', t('modelDisplayBtn'));
    btn.title = t('modelDisplayBtnTip');
    if (custom) btn.dataset.custom = 'true';
    const label = text(btn, 'span', t('modelDisplayBtn'), 'anomalous-model-btn-label');
    btn.replaceChildren(scanIcon('display'), label);
    btn.onclick = () => {
        if (owner._modelDisplayPop) {
            owner._modelDisplayPop.close(true);
            owner._modelDisplayClosedAt = 0;
            return;
        }
        if (performance.now() - (owner._modelDisplayClosedAt || 0) < 250) {
            owner._modelDisplayClosedAt = 0;
            return;
        }
        openModelDisplayPop(btn, owner);
    };
    return btn;
}

/** Synchronized Settings card under Look & Interaction (`ui_settings_page.js`). */
export function modelDisplaySettingsGroup(owner, { group, row, segment, toggleSwitch, redraw }) {
    const prefs = modelDisplayPrefs();
    return group('modelDisplaySettingsTitle',
        row('modelDisplayTagLabel', 'modelDisplayTagSettingsHelp', segment(
            TAG_BAR_MODES.map(mode => [mode, 'modelDisplayTag_' + mode]),
            prefs.tagBar,
            mode => {
                if (mode === 'hide') owner.modelTagSelection?.clear();
                setModelDisplayPrefs({ tagBar: mode });
                redraw();
            },
        ), { help: t('modelDisplayTagHint_' + prefs.tagBar) }),
        row('modelDisplayBaseLabel', 'modelDisplayBaseHelp', toggleSwitch(prefs.baseBar, checked => {
            if (!checked) owner.modelBase = null;
            setModelDisplayPrefs({ baseBar: checked });
            redraw();
        })),
        row('modelDisplayFilenameLabel', 'modelDisplayFilenameHelp', toggleSwitch(prefs.cardFilename, checked => {
            setModelDisplayPrefs({ cardFilename: checked });
            redraw();
        })),
        row('modelDisplayBadgesLabel', 'modelDisplayBadgesHelp', segment(
            CARD_BADGE_MODES.map(mode => [mode, 'modelDisplayBadge_' + mode]),
            prefs.cardBadges,
            mode => {
                setModelDisplayPrefs({ cardBadges: mode });
                redraw();
            },
        )),
    );
}
