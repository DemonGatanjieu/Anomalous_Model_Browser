/**
 * The ways part of "Materials & ways" (出图方法, ui_ai_side_views.js), under what the task hands its AI: the ready-made blocks Anomalous builds for
 * the AI (api/reference_blocks.py, a data file a block). First the ones that can run here, by use, a short
 * row each: its name (pressed, the row opens), a plain line of what it is for (the block's "guide", words
 * for people only), a "For the AI" switch the user turns it off with, so the AI is not offered it, and a
 * button that picks it for this task alone (the AI is told, and add_nodes builds it for that use). Open, a
 * row says what pictures it suits, what lands on the canvas and what it needs first, then how AMB builds
 * it (its "about"), where it came from, how it was tried (the card, a run's time)
 * and the models it recommends (api/block_models.json), each here or a button downloading it, link and
 * SHA256 from the list. Then the skills (api/ai_skills.py): advice the AI fetches for a kind of job, each
 * with its switch too, then the user's own cards and packs and those to add (ui_ai_cards.js); for a private task
 * only the private task's skill, as that is all its AI gets. Last,
 * folded, the blocks that lack a node pack or a model, each saying what (a pack opens ComfyUI-Manager's
 * list searched for it). GET /anomalous/ai_blocks, POST {name, on} or {skill, on}.
 * Browsing is the default: rows without their switches (one turned off says "AI won't use it"), the skills
 * folded; "Manage" beside the part's heading shows every switch and the count the AI is offered, "Done" goes back.
 * Read ahead when the page shows a task, so the part opens with it; read again quietly each time the page
 * comes up, and drawn anew only when something changed, so it stays as it was left; the rows and the fold left
 * open are kept across a redraw.
 */

import { resolveLocale, translate as t } from './locales.js';
import { anomalousAlert } from './ui_dialog.js';
import { openManager } from './ui_pack_usage.js';
import { downloadFrom } from './model_download.js';
import { formatSize } from './file_size.js';
import { openPosePicker } from './ui_pose_picker.js';
import { cardParts } from './ui_ai_cards.js';
import { kindWords } from './locales_control.js';

let reading = null; // the list being read
let shown = null; // { blocks, jobs } last read, or { error }
let redrawView = null; // draws the view again, once it was shown
const opened = new Set(); // the rows left open: a block's name, a skill's as "skill:<name>"
let missingOpen = false; // whether the fold of blocks lacking something was left open
let skillsOpen = false; // whether the fold of skills was left open
let managing = false; // the switches shown ("Manage"), else browsing

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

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

/** How the block was tried: the card, and a whole run's time for each model and size. */
function tested(block) {
    const record = block.tested || {};
    const runs = (record.runs || []).filter(run => run.seconds).map(run => t('aiBlocksRun', run));
    return runs.length ? el('div', 'anomalous-ai-block-source', t('aiBlocksTested', { gpu: record.gpu, vram: record.vram_gb, runs: runs.join(' · ') })) : null;
}

/**
 * The models the block recommends (those `wanted` keeps): each one here, or a button that downloads it (its link and
 * SHA256 from the list); null when none. The pose picker shows a family's pose models with it (ui_pose_picker.js).
 */
export function recommendedModels(block, owner, wanted = () => true) {
    const models = (block.recommended || []).filter(wanted);
    if (!models.length) return null;
    const box = el('div', 'anomalous-ai-block-models');
    box.append(el('span', 'anomalous-ai-block-source', t('aiBlocksModels')));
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

/** What the block suits, what lands on the canvas, what it needs first: a short list, each with its label. */
function guideList(guide) {
    const rows = [['fits', 'aiBlocksGuideFits'], ['canvas', 'aiBlocksGuideCanvas'], ['needs', 'aiBlocksGuideNeeds']].filter(([key]) => guide[key]);
    if (!rows.length) return null;
    const list = el('dl', 'anomalous-ai-block-guide');
    for (const [key, label] of rows) list.append(el('dt', '', t(label)), el('dd', '', guide[key]));
    return list;
}

/** The switch that turns `item` on or off for the AI; `key`: {name} for a block, {skill} for a skill. */
function onSwitch(item, key, redraw) {
    const toggle = el('input', 'anomalous-ai-block-switch');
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
    // Its words beside it, so a person knows whose switch it is: the AI's, not this task's. Shown while managing.
    const wrap = el('label', 'anomalous-ai-block-switch-wrap');
    wrap.title = toggle.title;
    wrap.append(toggle, el('span', 'anomalous-ai-block-switch-words', t('aiBlocksSwitchShort')));
    return wrap;
}

/** The button that picks `block` for task `task` or takes it back; `changed()` after (the task is read again, and the view with it). */
function useButton(block, task, changed) {
    const using = (task.toolbox?.ways || []).includes(block.name);
    const node = el('button', `anomalous-ai-block-use${using ? ' is-on' : ''}`, t(using ? 'aiBlocksUsing' : 'aiBlocksUse'));
    node.type = 'button';
    node.title = t(using ? 'aiBlocksUsingHint' : 'aiBlocksUseHint');
    node.setAttribute('aria-pressed', String(using));
    node.onclick = async () => {
        node.disabled = true;
        const answer = await fetch(`/anomalous/ai_tasks/${encodeURIComponent(task.id)}/way`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: block.name, on: !using }),
        }).catch(error => ({ statusText: error.message }));
        if (!answer.ok) await anomalousAlert(answer.statusText);
        node.disabled = false;
        changed();
    };
    return node;
}

/**
 * A row: the title, itself the button that opens it, a line of `lead` (else its `about`; all of it once open),
 * then `rest` (nodes shown only while it is open) and `always` (shown either way); `key` keeps it open across a redraw.
 */
function row(item, key, { classes = '', headExtra = [], rest = [], always = [], toggle, lead = '' }) {
    const node = el('div', `anomalous-ai-block${item.on ? '' : ' is-off'}${classes}${opened.has(key) ? ' is-open' : ''}`);
    const body = el('div', 'anomalous-ai-block-body');
    const head = el('div', 'anomalous-ai-block-head');
    const open = el('button', 'anomalous-ai-block-open');
    open.append(el('span', 'anomalous-ai-block-chevron', '▸'), el('span', 'anomalous-ai-block-title', words(item.title)));
    open.type = 'button';
    open.title = t('aiBlocksDetails');
    open.setAttribute('aria-label', `${t('aiBlocksDetails')}: ${words(item.title)}`);
    open.setAttribute('aria-expanded', String(opened.has(key)));
    open.onclick = () => {
        const now = !opened.has(key);
        if (now) opened.add(key);
        else opened.delete(key);
        node.classList.toggle('is-open', now);
        open.setAttribute('aria-expanded', String(now));
    };
    const actions = el('div', 'anomalous-ai-block-actions'); // "Use it this time" and the AI's switch, on the name's line
    actions.append(...headExtra, ...(item.on ? [] : [el('span', 'anomalous-ai-block-offtag', t('aiBlocksOffTag'))]), toggle);
    head.append(open, actions);
    const more = el('div', 'anomalous-ai-block-more');
    more.append(...rest);
    body.append(head, el('div', 'anomalous-ai-block-about', lead || words(item.about)), ...always, more);
    node.append(body);
    return node;
}

/** "Browse poses" on the Follow a skeleton way, "Browse depth maps" on the depth one: the control library on that tab,
 * usable whether or not its models are here yet. */
function poseButton(owner, kind) {
    const t = kindWords(() => kind);
    const node = el('button', 'anomalous-ai-block-use is-poses', t('poseBrowse'));
    node.type = 'button';
    node.title = t('poseBrowseHint');
    node.onclick = () => openPosePicker(owner, null, kind);
    return node;
}

function blockRow(block, ctx, redraw, task) {
    // What it suits, the canvas, its needs, then how AMB builds it, where it came from, how it was tried, its models: once opened.
    const guide = guideOf(block);
    const rest = [guideList(guide)].filter(Boolean);
    if (guide.what && words(block.about)) rest.push(el('div', 'anomalous-ai-block-source', t('aiBlocksHow', { how: words(block.about) })));
    if (block.better_with?.length) rest.push(el('div', 'anomalous-ai-block-source', t('aiBlocksBetterWith', { names: block.better_with.join(', ') })));
    if (words(block.source)) rest.push(el('div', 'anomalous-ai-block-source', t('aiBlocksSource', { source: words(block.source) })));
    rest.push(...[tested(block), recommendedModels(block, ctx.owner)].filter(Boolean));
    const extra = block.usable && block.on && !task.ended ? [useButton(block, task, ctx.changed)] : [];
    const control = /^control_(pose|depth)_preset$/.exec(block.name)?.[1];
    if (control) extra.unshift(poseButton(ctx.owner, control));
    return row(block, block.name, {
        classes: block.usable ? '' : ' is-missing',
        headExtra: extra,
        rest,
        always: block.usable ? [] : [lacks(block, ctx.owner)],
        toggle: onSwitch(block, { name: block.name }, redraw),
        lead: guide.what,
    });
}

/** The skills of the task's kind (`private`), folded: a title, what it advises, its switch; the user's own cards after AMB's. */
function skillsGroup(skills, redraw, isPrivate) {
    const mine = skills.filter(item => Boolean(item.private_only) === isPrivate);
    const group = el('details', 'anomalous-ai-blocks-missing anomalous-ai-blocks-skills');
    group.open = skillsOpen || managing;
    group.ontoggle = () => { if (!managing) skillsOpen = group.open; };
    group.append(el('summary', '', t('aiSkillsFold', { count: mine.length })),
        el('div', 'anomalous-ai-blocks-note', t(isPrivate ? 'aiSkillsNotePrivate' : 'aiSkillsNote')));
    const toggle = skill => onSwitch(skill, { skill: skill.name }, redraw);
    const rows = mine.filter(skill => !skill.kind).map(skill => row(skill, `skill:${skill.name}`, { toggle: toggle(skill) }));
    group.append(...(isPrivate ? rows : cardParts(rows, mine.filter(skill => skill.kind), shown.offers || [], {
        row, toggle, redraw, apply: (lists) => { shown = { ...shown, ...lists }; },
    })));
    return group;
}

/** The blocks that lack a pack or a model, folded: each says what it lacks. */
function missingFold(blocks, ctx, redraw, task) {
    const fold = el('details', 'anomalous-ai-blocks-missing');
    fold.open = missingOpen;
    fold.ontoggle = () => { missingOpen = fold.open; };
    fold.append(el('summary', '', t('aiBlocksMissingFold', { count: blocks.length })), ...blocks.map(block => blockRow(block, ctx, redraw, task)));
    return fold;
}

function listBox(ctx, redraw, task) {
    const body = el('div', `anomalous-ai-blocks${managing ? ' is-managing' : ''}`);
    if (!shown) {
        body.append(el('div', 'anomalous-ai-stage-empty', t('aiBlocksReading')));
        return body;
    }
    if (shown.error) {
        body.append(el('div', 'anomalous-ai-stage-empty', t('aiBlocksUnread', { error: shown.error })));
        return body;
    }
    const offered = shown.blocks.filter(block => block.usable && block.on).length;
    body.append(el('div', 'anomalous-ai-blocks-note', managing ? t('aiBlocksNote', { count: offered, total: shown.blocks.length }) : t('aiBlocksBrowse')));
    if (shown.note) body.append(el('div', 'anomalous-ai-blocks-note is-error', shown.note));
    const jobs = [...new Set([...shown.jobs, ...shown.blocks.map(block => block.job)])];
    const inOrder = jobs.flatMap(job => shown.blocks.filter(block => block.job === job));
    for (const job of jobs) {
        const blocks = inOrder.filter(block => block.job === job && block.usable);
        if (!blocks.length) continue;
        const group = el('div', 'anomalous-ai-blocks-group');
        group.append(el('div', 'anomalous-ai-blocks-job', t(`aiBlocksJob_${job}`)), ...blocks.map(block => blockRow(block, ctx, redraw, task)));
        body.append(group);
    }
    if (shown.skills?.length) body.append(skillsGroup(shown.skills, redraw, task.private === true));
    const missing = inOrder.filter(block => !block.usable);
    if (missing.length) body.append(missingFold(missing, ctx, redraw, task));
    return body;
}

/**
 * The part into `holder`: its heading ("Ways", "Manage" beside it), then the list. `ctx`: {owner, changed}.
 * `fresh`: the page was just opened, so the list is read again; `draw`: what is in `holder` is not this task's yet;
 * `task`: the task shown (a private one has its own skills). The page keeps where it was scrolled to.
 */
export function renderBlocksView(holder, ctx, { fresh, draw, task }) {
    redrawView = () => {
        const scroller = holder.closest('.anomalous-ai-stage-body');
        const top = scroller?.scrollTop || 0;
        const manage = el('button', `anomalous-ai-blocks-manage${managing ? ' is-on' : ''}`, t(managing ? 'aiBlocksManageDone' : 'aiBlocksManage'));
        manage.type = 'button';
        manage.title = t('aiBlocksManageHint');
        manage.setAttribute('aria-pressed', String(managing));
        manage.onclick = () => {
            managing = !managing;
            redrawView();
        };
        const head = el('div', 'anomalous-ai-board-head');
        head.append(el('span', '', t('aiSideBlocks')), manage);
        holder.replaceChildren(head, listBox(ctx, redrawView, task));
        if (scroller) scroller.scrollTop = top;
    };
    if (fresh || !shown) read();
    if (draw) redrawView();
}
