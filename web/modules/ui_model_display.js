/**
 * Models page display customization (state in model_display_prefs.js):
 * - A compact 「显示」 / Display button at the right end of `.anomalous-model-bases` opening an
 *   anchored floating popover (`ui_float_pop.js`) with 5 live controls:
 *     1. Show file names (the switch every page shares, model_names.js)
 *     2. Open all versions (ui_model_versions.js)
 *     3. Base model bar (`true` / `false`)
 *     4. Card filename subtitle (`true` / `false`)
 *     5. Card badges (`always` / `hover` / `hide`)
 * - Card badges apply immediately via `data-amb-card-badges` on `#anomalous-grid`.
 * - 3 to 5 also mount in Settings -> Look & Interaction via `modelDisplaySettingsGroup`.
 */

import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { scanIcon } from './scan_icons.js';
import { openFloat } from './ui_float_pop.js';
import { setShowsFileNames, showsFileNames } from './model_names.js';
import { allOpen, setAllOpen } from './ui_model_versions.js';
import {
    CARD_BADGE_MODES,
    hasCustomModelDisplay, modelDisplayPrefs, resetModelDisplayPrefs, setModelDisplayPrefs,
} from './model_display_prefs.js';

/** Applies the badge preference to `#anomalous-grid` without rebuilding cards. */
export function applyModelDisplayAttrs(grid, prefs = modelDisplayPrefs()) {
    if (!grid) return;
    if (prefs.cardBadges === 'always') delete grid.dataset.ambCardBadges;
    else grid.dataset.ambCardBadges = prefs.cardBadges;
}

/** Whether anything in the panel differs from its default. */
const customised = prefs => hasCustomModelDisplay(prefs) || showsFileNames() || allOpen();

/** Updates the live 「显示」 button's pressed/custom state in place. */
export function syncModelDisplayButton(grid, prefs = modelDisplayPrefs()) {
    const btn = grid?.querySelector?.('.anomalous-model-display-btn');
    if (!btn) return;
    const custom = customised(prefs);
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

        const nameInput = buildToggleRow(pop, {
            labelKey: 'modelNamesShowFiles',
            helpKey: 'modelNamesShowFilesHint',
            onChange: checked => {
                setShowsFileNames(checked);
                sync();
                syncModelDisplayButton(owner.grid);
            },
        });
        nameInput.dataset.displayPref = 'fileNames';

        const openAll = checked => {
            setAllOpen(checked);
            sync();
            void owner.loadModels();
        };
        const versionsInput = buildToggleRow(pop, { labelKey: 'modelVersionsAll', helpKey: 'modelVersionsAllHint', onChange: openAll });
        versionsInput.dataset.displayPref = 'allVersions';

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

        const fileInput = buildToggleRow(pop, {
            labelKey: 'modelDisplayFilenameLabel',
            helpKey: 'modelDisplayFilenameHelp',
            onChange: checked => {
                setModelDisplayPrefs({ cardFilename: checked });
                sync();
            },
        });
        fileInput.dataset.displayPref = 'cardFilename';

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
            if (showsFileNames()) setShowsFileNames(false);
            if (allOpen()) openAll(false);
            sync();
            syncModelDisplayButton(owner.grid);
        };

        function sync() {
            const prefs = modelDisplayPrefs();
            nameInput.checked = showsFileNames();
            versionsInput.checked = allOpen();
            baseInput.checked = prefs.baseBar;
            fileInput.checked = prefs.cardFilename;
            for (const [mode, btn] of badgeBtns) {
                btn.setAttribute('aria-checked', String(prefs.cardBadges === mode));
            }
            resetBtn.disabled = !customised(prefs);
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

/** Trigger button at the right end of `.anomalous-model-bases` (after Filter). */
export function modelDisplayButton(owner) {
    const custom = customised(modelDisplayPrefs());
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
