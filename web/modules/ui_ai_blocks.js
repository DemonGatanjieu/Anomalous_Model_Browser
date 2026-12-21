/**
 * The AI page's "What the AI may use": two tabs, the ready-made ways AMB builds for the AI (api/reference_blocks.py,
 * a data file a block) and the advice and cards it reads (api/ai_skills.py, ui_ai_cards.js). Either is a list of
 * names beside the one chosen (ui_ai_split.js), so a page shows one thing at a time. A way's side says in a line what
 * it does (the block's "guide", words for people only), what it suits, what lands on the canvas, what it still lacks (a
 * pack opens ComfyUI-Manager's list searched for it) and the models it recommends (api/block_models.json), each here or
 * a button downloading it, link and SHA256 from the list; folded under "More", how AMB builds it, where it came from
 * and how it was tried. Its switch keeps it from the AI: GET /anomalous/ai_blocks, POST {name, on} or {skill, on}.
 * "Manage" shows every switch in the list, to go through many. The ways that lack something are folded at the end.
 * Read quietly each time the page comes up and drawn anew only when something changed; the tab, the one chosen and the
 * folds are kept across a redraw.
 */

import { resolveLocale, translate as t } from './locales.js';
import { openManager } from './ui_pack_usage.js';
import { downloadFrom } from './model_download.js';
import { formatSize } from './file_size.js';
import { openPosePicker } from './ui_pose_picker.js';
import { cardGroups } from './ui_ai_cards.js';
import { detailHead, facts, namedSwitch, splitView } from './ui_ai_split.js';
import { art } from './ui_ai_art.js';
import { icon } from './ui_ai_icons.js';
import { el } from './ui_dom.js';
import { kindWords } from './locales_control.js';

let reading = null; // the list being read
let shown = null; // { blocks, jobs } last read, or { error }
let redrawView = null; // draws the view again, once it was shown
const chosen = { ways: '', advice: '' }; // the one shown in each tab
let tab = 'ways';
let missingOpen = false; // whether the fold of blocks lacking something was left open
let moreOpen = false; // whether a way's "More" was left open
let managing = false; // the switches shown in the list ("Manage")
let split = null; // the list on show, let go before the next
const JOB_ICONS = { picture: 'image', repaint: 'pencil', new_background: 'combos', refine: 'sparkle', upscale: 'expand', follow: 'figure', detail: 'target', process: 'filter' };
const WAY_ART = { picture: 'way_picture', repaint: 'way_repaint', new_background: 'way_new_background', refine: 'way_refine', upscale: 'way_upscale', follow: 'way_follow', detail: 'way_detail', process: 'way_process' };

const words = value => (resolveLocale() === 'zh' ? value?.zh : value?.en) || value?.en || value?.zh || '';
// A block's words for people ({what, fits, canvas, needs}) in the page's language; {} when it has none.
const guideOf = block => (resolveLocale() === 'zh' ? block.guide?.zh : block.guide?.en) || block.guide?.en || block.guide?.zh || {};

async function ask(body) {
    const answer = await fetch('/anomalous/ai_blocks', body ? {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    } : undefined);
    const data = await answer.json().catch(() => ({}));
    if (!answer.ok) throw new Error(data.error || answer.statusText);
    return data;
}

/** Reads the list unless that is under way; the view is drawn anew if it changed. A failed read keeps a list that shows. */
function read() {
    if (reading) return;
    reading = ask().then((data) => {
        const changed = JSON.stringify(data) !== JSON.stringify(shown);
        shown = data;
        return changed;
    }, (error) => {
        if (shown?.blocks) return false;
        shown = { error: error.message };
        return true;
    }).then((changed) => {
        reading = null;
        if (changed) redrawView?.();
    });
}

/** What the block lacks, a line each: its packs (each a way into the Manager) and its models. */
function lacks(block, owner) {
    const box = el('div', 'anomalous-ai-block-lacks');
    for (const pack of block.packs.filter(item => !item.installed)) {
        const node = el('button', 'anomalous-ai-block-lack is-pack', t('aiBlocksNeedsPack', { name: pack.name }));
        node.type = 'button';
        node.title = t('aiBlocksFindPack');
        node.onclick = () => void openManager(owner, { name: pack.name });
        box.append(node);
    }
    for (const model of block.models) {
        box.append(el('span', 'anomalous-ai-block-lack', t(`aiBlocksNeeds_${model.kind}`, { what: t(`aiBlocksWhat_${model.what || 'none'}`) })));
    }
    return box;
}

/** How the block was tried: the card, and a whole run's time for each model and size; "" when it was not. */
function tested(block) {
    const record = block.tested || {};
    const runs = (record.runs || []).filter(run => run.seconds).map(run => t('aiBlocksRun', run));
    return runs.length ? t('aiBlocksTestedOn', { gpu: record.gpu, vram: record.vram_gb, runs: runs.join(' · ') }) : '';
}

/**
 * The models the block recommends (those `wanted` keeps): each one here, or a button that downloads it (its link and
 * SHA256 from the list); null when none; `named`: with "Recommended models" before them. The pose picker shows a family's pose models with it (ui_pose_picker.js).
 */
export function recommendedModels(block, owner, wanted = () => true, named = true) {
    const models = (block.recommended || []).filter(wanted);
    if (!models.length) return null;
    const box = el('div', 'anomalous-ai-block-models');
    if (named) box.append(el('span', 'anomalous-ai-block-source', t('aiBlocksModels')));
    for (const model of models) {
        const about = t('aiBlocksModelAbout', { license: model.license, folder: [model.folder, model.subfolder].filter(Boolean).join('/'), base: model.base || '—' });
        if (model.installed) {
            const here = el('span', 'anomalous-ai-block-model is-here', `✓ ${model.title}`);
            here.title = about;
            box.append(here);
            continue;
        }
        const get = el('button', 'anomalous-ai-block-model', t('aiBlocksDownload', { name: model.title, size: formatSize(model.size) }));
        get.type = 'button';
        get.title = about;
        get.onclick = async () => {
            get.disabled = true;
            try {
                await downloadFrom(owner, { url: model.sources[0].url, hash: model.sha256, type: model.folder, folder: model.subfolder, name: model.file });
                get.textContent = t('aiBlocksDownloading', { name: model.title });
            } catch (error) {
                get.disabled = false;
                get.textContent = t('aiBlocksDownloadFailed', { name: model.title, error: error.message });
            }
        };
        box.append(get);
    }
    return box;
}

/** The switch that turns `item` on or off for the AI; `key`: {name} for a block, {skill} for a skill. */
function onSwitch(item, key, redraw) {
    const toggle = el('input', 'anomalous-scan-switch anomalous-ai-block-switch');
    toggle.type = 'checkbox';
    toggle.setAttribute('role', 'switch');
    toggle.checked = item.on;
    toggle.title = t(item.on ? 'aiBlocksOnHint' : 'aiBlocksOffHint');
    toggle.setAttribute('aria-label', t('aiBlocksSwitch', { name: words(item.title) }));
    toggle.onchange = async () => {
        toggle.disabled = true;
        try {
            shown = await ask({ ...key, on: toggle.checked });
        } catch (error) {
            toggle.checked = !toggle.checked;
            shown = { ...shown, note: error.message };
        }
        redraw();
    };
    return toggle;
}

/** "Browse poses" on the Follow a skeleton way, "Browse depth maps" on the depth one: the control library on that tab,
 * usable whether or not its models are here yet. */
function poseButton(owner, kind) {
    const t = kindWords(() => kind);
    const node = el('button', 'anomalous-ai-block-use', t('poseBrowse'));
    node.type = 'button';
    node.title = t('poseBrowseHint');
    node.onclick = () => openPosePicker(owner, null, kind);
    return node;
}

/** Everything known about a way, its technical part folded. */
function wayDetail(block, ctx, redraw) {
    const guide = guideOf(block);
    const about = words(block.about);
    const control = /^control_(pose|depth)_preset$/.exec(block.name)?.[1];
    const more = el('details', 'anomalous-ai-split-more');
    more.open = moreOpen;
    more.ontoggle = () => { moreOpen = more.open; };
    const said = facts([
        [t('aiBlocksGuideNeeds'), guide.needs], guide.what && [t('aiBlocksHow'), about],
        [t('aiBlocksBetterWith'), (block.better_with || []).join(', ')], [t('aiBlocksSource'), words(block.source)], [t('aiBlocksTested'), tested(block)],
    ].filter(Boolean));
    more.append(el('summary', '', t('aiBlocksMore')), ...(said ? [said] : []));
    const models = recommendedModels(block, ctx.owner, undefined, false);
    return [
        detailHead({ artNode: art(WAY_ART[block.job] || 'way_refine', 'anomalous-ai-split-art-img', 56), over: t(`aiBlocksJob_${block.job}`), name: words(block.title),
            actions: [namedSwitch(onSwitch(block, { name: block.name }, redraw))] }),
        el('p', 'anomalous-ai-split-lead', guide.what || about),
        facts([!block.usable && [t('aiBlocksLacks'), lacks(block, ctx.owner)], [t('aiBlocksGuideFits'), guide.fits], [t('aiBlocksGuideCanvas'), guide.canvas],
            [t('aiBlocksModelsLabel'), models]].filter(Boolean)),
        control && poseButton(ctx.owner, control),
        said && more,
    ].filter(Boolean);
}

/** The ways by job, those that can run here first; the others folded, faint. */
function wayGroups(ctx, redraw) {
    const jobs = [...new Set([...shown.jobs, ...shown.blocks.map(block => block.job)])];
    const short = block => words(block.title).replace(`${t(`aiBlocksJob_${block.job}`)}·`, ''); // its group says the rest
    const row = block => ({
        key: block.name, name: block.usable ? short(block) : words(block.title), off: !block.on, faint: !block.usable,
        icon: icon(JOB_ICONS[block.job] || 'sparkle', 15, 'anomalous-ai-split-row-icon'),
        note: block.on || managing ? '' : t('aiBlocksOffTag'),
        toggle: managing && onSwitch(block, { name: block.name }, redraw), detail: () => wayDetail(block, ctx, redraw),
    });
    const groups = jobs.map(job => ({ title: t(`aiBlocksJob_${job}`), rows: shown.blocks.filter(block => block.job === job && block.usable).map(row) }));
    const missing = jobs.flatMap(job => shown.blocks.filter(block => block.job === job && !block.usable));
    groups.push({ title: t('aiBlocksMissingFold', { count: missing.length }), rows: missing.map(row),
        fold: { open: missingOpen, toggled: (open) => { missingOpen = open; } } });
    return groups.filter(group => group.rows.length);
}

/** The advice AMB comes with, and the user's own cards around it. */
function adviceGroups(ctx, redraw) {
    const skills = (shown.skills || []).filter(skill => !skill.private_only);
    return cardGroups(skills, shown.offers || [], {
        managing, redraw, toggle: skill => onSwitch(skill, { skill: skill.name }, redraw),
        apply: (lists) => { shown = { ...shown, ...lists }; },
    });
}

/** The way back, the tabs and "Manage", a line. */
function head(back, redraw) {
    const bar = el('div', 'anomalous-ai-blocks-bar');
    const tabs = el('div', 'anomalous-control-tabs');
    tabs.setAttribute('role', 'tablist');
    for (const name of ['ways', 'advice']) {
        const node = el('button', 'anomalous-control-tab', t(`aiBlocksTab_${name}`));
        node.type = 'button';
        node.setAttribute('role', 'tab');
        node.setAttribute('aria-selected', String(tab === name));
        node.onclick = () => { tab = name; redraw(true); };
        tabs.append(node);
    }
    const manage = el('button', `anomalous-ai-blocks-manage${managing ? ' is-on' : ''}`, t(managing ? 'aiBlocksManageDone' : 'aiBlocksManage'));
    manage.type = 'button';
    manage.title = t('aiBlocksManageHint');
    manage.setAttribute('aria-pressed', String(managing));
    manage.onclick = () => { managing = !managing; redraw(); };
    bar.append(back, tabs, manage);
    return bar;
}

function content(ctx, redraw) {
    if (!shown || shown.error) return [el('div', 'anomalous-ai-stage-empty', shown ? t('aiBlocksUnread', { error: shown.error }) : t('aiBlocksReading'))];
    split = splitView({
        groups: tab === 'ways' ? wayGroups(ctx, redraw) : adviceGroups(ctx, redraw), label: t(`aiBlocksTab_${tab}`),
        chosen: chosen[tab], choose: (key) => { chosen[tab] = key; },
    });
    return [shown.note && el('div', 'anomalous-ai-blocks-note is-error', shown.note), split.node].filter(Boolean);
}

/**
 * The part into `holder`. `ctx`: {owner, back: the button that leaves the page}. It is read again each time and shown at once as last read; the page keeps
 * where it was scrolled to and the keyboard where it was.
 */
export function renderBlocksView(holder, ctx) {
    redrawView = (fromTop = false) => {
        const scroller = holder.closest('.anomalous-ai-archive');
        const top = fromTop ? 0 : scroller?.scrollTop || 0;
        const focused = holder.contains(document.activeElement) ? document.activeElement : null;
        const again = focused && (focused.dataset.key ? `[data-key="${CSS.escape(focused.dataset.key)}"]` : focused.getAttribute('aria-label')
            ? `[aria-label="${CSS.escape(focused.getAttribute('aria-label'))}"]` : focused.className && `.${CSS.escape(focused.classList[0])}`);
        split?.dispose();
        split = null;
        holder.replaceChildren(el('div', 'anomalous-ai-blocks'));
        holder.firstChild.append(head(ctx.back, redrawView), ...content(ctx, redrawView));
        if (again) holder.querySelector(again)?.focus({ preventScroll: true });
        if (scroller) scroller.scrollTop = top;
    };
    read();
    redrawView();
}
