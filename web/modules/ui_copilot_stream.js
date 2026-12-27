/**
 * The AI co-pilot's conversation (ui_copilot.js): the events of copilot_events.js drawn one under the
 * other, as a chat. The user's words on the right; the AI's words on the left, with the pictures it
 * showed; one line for a stretch of work on the canvas, with what it added, the cards it read and "Show on canvas"; a
 * run with its pictures (or where it stands while it goes, and Stop); a question with what it asks: a
 * pick among pictures is answered here by pressing a picture (the turn bar under the conversation
 * says what is picked and sends it, ui_copilot_turn.js), other questions are answered in the turn bar;
 * cards the AI showed (a plan, a table) as they are; quiet lines for the rest. Each event keeps its
 * node while its words stay the same, so a redraw never moves what the user reads. Through the AI view
 * (ui_copilot_lens.js) words and pictures are drawn as the AI got them.
 */

import { resolveLocale, translate as t } from './locales.js';
import { oneLanguage, sameWords } from './copilot_events.js';
import { toolKey, outputUrl, isVideo, templateName, templateOf } from './ai_task_view.js';
import { noteNode } from './ai_text_format.js';
import { icon } from './ui_ai_icons.js';
import { renderPanel } from './ui_ai_panel.js';
import { progressWords, stopButton, clock } from './ui_ai_run_live.js';
import { recipeOfRun } from './ai_run_recipe.js';
import { undoableCount } from './ui_ai_chain.js';
import { firstHint } from './ui_ai_hint.js';
import { audioResults } from './ui_ai_audio_results.js';
import { cardsSeen } from './ui_card_seen.js';
import { el } from './ui_dom.js';

const ASKING = new Set(['choices', 'input', 'picks', 'prompts', 'plan']); // the rest of a panel is drawn by the panel's own card

function button(className, label, onClick, title = '') {
    const node = el('button', className);
    node.type = 'button';
    if (label instanceof Node) node.append(label);
    else node.textContent = label;
    if (title) node.title = title;
    node.onclick = onClick;
    return node;
}

const shapes = new Map(); // a picture's address -> its width over its height, once seen: drawn again it has its size at once

/** Gives `frame` the shape of the picture or video in it, within what a row can hold. */
function shape(frame, media, ctx) {
    const set = () => frame.style.setProperty('--cp-pic-ratio', shapes.get(media.src));
    if (shapes.has(media.src)) return set();
    media.addEventListener(media.tagName === 'VIDEO' ? 'loadedmetadata' : 'load', () => {
        if (shapes.size > 500) shapes.clear();
        shapes.set(media.src, Math.min(2, Math.max(0.5, (media.naturalWidth || media.videoWidth) / (media.naturalHeight || media.videoHeight) || 1)));
        set();
        ctx.grew();
    }, { once: true });
}

/** A picture of `images`, pressed: `press(image)` (picking, or the viewer). Through the AI view a hidden picture is its token. */
function picture(image, ctx, { press, picked = false, number = 0 } = {}) {
    const frame = button(`anomalous-copilot-pic${picked ? ' is-picked' : ''}`, '', () => press(image));
    const token = ctx.lens?.pictureToken(image);
    if (token) {
        frame.classList.add('is-veiled');
        frame.append(el('span', 'anomalous-copilot-pic-token', token));
    } else if (isVideo(image)) {
        const video = el('video');
        video.src = outputUrl(image);
        video.muted = true;
        video.preload = 'metadata';
        shape(frame, video, ctx);
        frame.append(video);
    } else {
        const img = el('img');
        img.loading = 'lazy';
        img.alt = image.filename || '';
        img.src = outputUrl(image);
        img.onerror = () => frame.classList.add('is-gone');
        shape(frame, img, ctx);
        frame.append(img);
    }
    if (number) frame.append(el('span', 'anomalous-copilot-pic-number', String(number)));
    if (picked) frame.append(el('span', 'anomalous-copilot-pic-check', '✓'));
    frame.title = token ? t('copilotLensPicture') : image.filename || '';
    return frame;
}

function pictures(images, ctx, extra = () => ({})) {
    const grid = el('div', `anomalous-copilot-pics is-${Math.min(images.length, 4)}`);
    grid.append(...images.map((image, at) => picture(image, ctx, { press: item => ctx.openPictures(images, item), ...extra(image, at) })));
    return grid;
}

const said = (text, ctx, className, step = null) => {
    const shown = ctx.lens ? ctx.lens.words(text, step) : text;
    return noteNode(shown, className);
};

function you(event, ctx) {
    const row = el('div', 'anomalous-copilot-you');
    const bubble = el('div', 'anomalous-copilot-bubble');
    const words = event.text || (event.step.tool === 'user_pictures' ? t('aiPicturesStep', { count: event.images.length }) : '');
    if (words) bubble.append(said(words, ctx, 'anomalous-copilot-bubble-text', event.step));
    const refs = event.refs.map(ref => ref?.name || ref?.label || ref?.title).filter(Boolean);
    if (refs.length) {
        const chips = el('div', 'anomalous-copilot-refs');
        chips.append(...refs.map(name => el('span', 'anomalous-copilot-ref', ctx.lens ? ctx.lens.words(name, event.step) : name)));
        bubble.append(chips);
    }
    if (event.images.length) bubble.append(pictures(event.images, ctx));
    row.append(bubble);
    if (event.step.delivered === false) row.append(el('div', 'anomalous-copilot-unread', t('copilotUnread')));
    return row;
}

/** The AI's line: its mark at the left, then `body`. */
function aiRow(className, ...body) {
    const row = el('div', `anomalous-copilot-ai ${className}`);
    const mark = el('span', 'anomalous-copilot-ai-mark');
    mark.append(icon('sparkle', 14));
    const main = el('div', 'anomalous-copilot-ai-main');
    main.append(...body.filter(Boolean));
    row.append(mark, main);
    return row;
}

function ai(event, ctx) {
    const shown = event.images.length && !event.picturesBelow ? pictures(event.images, ctx) : null;
    const below = event.picturesBelow ? el('div', 'anomalous-copilot-below', t('copilotPicturesBelow', { count: event.images.length })) : null;
    return aiRow('is-said', event.text ? said(event.text, ctx, 'anomalous-copilot-ai-text', event.step) : null, shown, below);
}

const lookWords = looks => looks.map(stage => t(`copilotLook_${stage}`)).join(t('copilotListJoin'));

function failedLines(failed) {
    if (!failed.length) return null;
    const box = el('div', 'anomalous-copilot-failed');
    box.append(icon('alert', 13), el('span', '', t('copilotFailed', { count: failed.length })),
        el('span', 'anomalous-copilot-failed-why', oneLanguage(failed.at(-1).error || failed.at(-1).summary || '', resolveLocale()).slice(0, 160)));
    return box;
}

function work(event, ctx) {
    const card = el('div', 'anomalous-copilot-work');
    const head = el('div', 'anomalous-copilot-work-head');
    head.append(icon('nodes', 15));
    const words = el('div', 'anomalous-copilot-work-words');
    const lines = [];
    if (event.added.length) {
        const names = [...new Set(event.added.map(item => item.name))];
        lines.push(t('copilotAdded', { count: event.added.length, names: names.slice(0, 4).join(t('copilotListJoin')) + (names.length > 4 ? '…' : '') }));
    }
    if (event.changed) lines.push(t('copilotChanged', { count: event.changed }));
    if (event.wired) lines.push(t('copilotWired', { count: event.wired }));
    if (event.removed) lines.push(t('copilotRemoved', { count: event.removed }));
    words.append(el('div', 'anomalous-copilot-work-what', lines.join(t('copilotSentenceJoin')) || t(event.templates.length ? 'copilotTemplateOpened' : 'copilotTouched')));
    if (event.looks.length) words.append(el('div', 'anomalous-copilot-work-looks', t('copilotAlsoLooked', { what: lookWords(event.looks) })));
    const cards = cardsSeen(event.read, t('seenRead'), ctx.owner);
    if (cards) words.append(cards);
    head.append(words);
    const tools = el('div', 'anomalous-copilot-work-tools');
    if (event.nodes.length) tools.append(button('anomalous-copilot-chip', t('copilotShowOnCanvas'), () => ctx.showNodes(event.nodes)));
    if (undoableCount(event.steps, ctx.entries)) tools.append(button('anomalous-copilot-chip is-quiet', t('copilotUndo'), () => ctx.undo(event.steps)));
    if (tools.childElementCount) head.append(tools);
    card.append(head, ...event.templates.map(template => templateRow(template, ctx)));
    const hint = tools.childElementCount > 1 ? firstHint('undo', t('copilotFirstUndo')) : null; // once: undo is there
    if (hint) card.append(hint);
    const failed = failedLines(event.failed);
    if (failed) card.append(failed);
    return aiRow('is-work', card);
}

/**
 * One of ComfyUI's templates the AI took: its picture, its name in the user's language and what it is, with the way to
 * its details in the templates browser (what it needs, open it again).
 */
function templateRow(template, ctx) {
    const row = el('div', 'anomalous-copilot-template');
    const thumb = el('span', 'anomalous-copilot-template-thumb');
    const blank = () => thumb.replaceChildren(icon('blocks', 16));
    if (template.thumb) {
        const img = el('img');
        Object.assign(img, { alt: '', loading: 'lazy', decoding: 'async', src: template.thumb });
        img.onerror = blank;
        thumb.append(img);
    } else blank();
    const words = el('span', 'anomalous-copilot-template-words');
    const name = templateName(template, resolveLocale());
    const about = templateName({ title: template.about }, resolveLocale()); // what it does, in a line; else what it is
    words.append(el('span', 'anomalous-copilot-template-name', name), el('span', 'anomalous-copilot-template-kind', about || t('copilotTemplateKind')));
    words.title = [name, about].filter(Boolean).join('\n');
    const see = button('anomalous-copilot-chip is-quiet', t('copilotTemplateSee'),
        () => void import('./ui_recipe_examples.js').then(module => module.showOfficialTemplate(ctx.owner, template)));
    row.append(thumb, words, see);
    return row;
}

function looked(event, ctx) {
    const line = el('div', 'anomalous-copilot-quiet', event.looks.length ? t('copilotLooked', { what: lookWords(event.looks) }) : '');
    const cards = cardsSeen(event.read, t('seenReadAi'), ctx.owner);
    if (cards) line.append(cards);
    line.hidden = !line.hasChildNodes();
    return line;
}

function run(event, ctx) {
    const step = event.step;
    if (event.state === 'running' || event.state === 'allowed') {
        const live = el('div', 'anomalous-copilot-run is-live');
        const { words, share } = progressWords(step.progress || { state: 'submitting' });
        const bar = el('div', 'anomalous-copilot-bar');
        const fill = el('i');
        if (share === null) bar.classList.add('is-unknown');
        else fill.style.width = `${Math.round(share * 100)}%`;
        bar.append(fill);
        const line = el('div', 'anomalous-copilot-run-line');
        line.append(el('span', '', t('copilotRunning')), el('span', 'anomalous-copilot-run-words', words),
            el('span', 'anomalous-copilot-run-clock', clock(Math.max(0, Date.now() / 1000 - step.at))), stopButton(ctx.taskId, step.id, ctx.changed, true));
        live.append(line, bar);
        return aiRow('is-run', live);
    }
    if (!event.images.length) {
        return event.failed
            ? aiRow('is-run', failedLines([step]))
            : el('div', 'anomalous-copilot-quiet', [t('copilotRanNothing'), templateWords(step)].filter(Boolean).join(' · '));
    }
    return aiRow('is-run', el('div', 'anomalous-copilot-made', t('copilotMade', { count: event.images.length })), pictures(event.images, ctx), usedLine(event, ctx), cardsSeen(event.read, t('seenBefore'), ctx.owner));
}

/** The ComfyUI template a run ran, named; '' for any other run. */
function templateWords(step) {
    const template = templateOf(step);
    return template ? t('copilotTemplateUsed', { name: templateName(template, resolveLocale()) }) : '';
}

/** What a run was made with, in one line: the template, the models and LoRAs, the size, the steps, the sampler (ai_run_recipe.js). */
function usedLine(event, ctx) {
    const recipe = recipeOfRun(event.step, ctx.task);
    const name = item => (ctx.lens && item.token ? item.token : String(item.file || '').split(/[\\/]/).pop().replace(/\.[^.]+$/, ''));
    const sampler = recipe.sampler || {};
    const parts = [templateWords(event.step), ...recipe.models.map(name), ...recipe.loras.map(lora => `${name(lora)}${lora.strength !== null && lora.strength !== undefined ? ` ${lora.strength}` : ''}`),
        sampler.width && sampler.height ? `${sampler.width}×${sampler.height}` : '', sampler.steps ? t('aiRunSteps', { steps: sampler.steps }) : '', sampler.samplerName || ''].filter(Boolean);
    return parts.length ? el('div', 'anomalous-copilot-used', t('copilotUsed', { what: parts.join(' · ') })) : null;
}

/** The pick among pictures of `block`: pressing one picks it (the turn bar sends it); once answered, the chosen marked. */
function pickGrid(event, block, ctx) {
    const answer = (event.step.answers || {})[block.id];
    const items = Array.isArray(block.items) ? block.items : [];
    const chosen = new Set(answer?.choice || []);
    const open = !answer && !event.panel.closed;
    const pickedNow = ctx.picked(event.step.id, block.id);
    const grid = el('div', `anomalous-copilot-pics is-${Math.min(items.length, 4)} is-pick${open ? ' is-open' : ''}`);
    grid.append(...items.map((item, at) => {
        const mine = open ? pickedNow.has(item.id) : chosen.has(item.id);
        const node = picture(item, ctx, { number: at + 1, picked: mine,
            press: open ? () => ctx.pick(event.step, block, item.id) : image => ctx.openPictures(items, image) });
        if (item.recommended && open) node.append(el('span', 'anomalous-copilot-pic-tag', t('copilotRecommended')));
        return node;
    }));
    return grid;
}

function answerLine(block, answer) {
    if (!answer) return null;
    if (answer.skipped) return el('div', 'anomalous-copilot-answered', t('copilotLeftToAi'));
    const words = answer.labels?.length ? answer.labels.join(t('copilotListJoin')) : answer.text || answer.picked || '';
    return el('div', 'anomalous-copilot-answered', t('copilotYouAnswered', { answer: String(words) }));
}

function ask(event, ctx) {
    const info = (event.panel.blocks || []).filter(block => block && !ASKING.has(block.type));
    const own = event.asks.every(block => ['picks', 'choices', 'input'].includes(block.type));
    if (!own) return aiRow('is-card', renderPanel(event.step, ctx.panelCtx)); // a plan, prompts: the card answers itself
    const body = [];
    if (info.length) body.push(renderPanel({ ...event.step, panel: { ...event.panel, blocks: info } }, ctx.panelCtx));
    else if (event.panel.title && !event.asks.some(block => !block.question || sameWords(block.question, event.panel.title))) {
        body.push(el('div', 'anomalous-copilot-ask-title', event.panel.title)); // a question asked alone has its words as the title too: said once
    }
    for (const block of event.asks) {
        const answer = (event.step.answers || {})[block.id];
        const question = el('div', `anomalous-copilot-question${answer ? ' is-answered' : ''}`);
        question.append(icon('question', 14), el('span', '', block.question || event.panel.title || ''));
        body.push(question);
        if (block.type === 'picks') body.push(pickGrid(event, block, ctx));
        const answered = answerLine(block, answer);
        if (answered) body.push(answered);
    }
    return aiRow('is-ask', ...body);
}

function show(event, ctx) {
    return aiRow('is-card', renderPanel(event.step, ctx.panelCtx));
}

function gate(event) {
    const line = el('div', 'anomalous-copilot-question is-gate');
    line.append(icon('shield', 14), el('span', '', t(`aiGateQ_${event.step.gate?.gate}`)));
    return aiRow('is-ask', line, el('div', 'anomalous-copilot-waits', t('copilotWaitsBelow')));
}

// The user's own switches and choices, and the notes the page words itself (the record keeps both languages).
const OWN_WORDS = {
    user_halt: step => t(step.pause ? 'aiPausedByYou' : 'aiHaltedByYou'),
    user_canvas: step => t(step.canvas === 'new' ? 'aiCanvasChoseNew' : 'aiCanvasChoseCurrent'),
    user_privacy: step => t(step.privacy ? 'aiPrivacyChoseOn' : 'aiPrivacyChoseOff'),
    user_stop: () => t('aiRunStoppedByYou'),
    user_verdict: step => t(`aiVerdictSaid_${step.verdict}`),
    new_route: () => t('aiNewRouteNote'),
};

function mark(event, ctx) {
    const step = event.step;
    const text = ctx.lens ? ctx.lens.words(event.text, step) : event.text;
    const named = t(toolKey(step.tool));
    const words = OWN_WORDS[step.tool] ? OWN_WORDS[step.tool](step)
        : step.kind === 'decision' ? t('copilotDecided', { text })
            : step.kind === 'outside' ? t('copilotOutside', { text })
                : text ? t('copilotNote', { text })
                    : named.startsWith('aiTool_') ? '' : named;
    const line = el('div', 'anomalous-copilot-quiet', words && event.times > 1 ? `${words}${t('copilotTimes', { count: event.times })}` : words);
    line.hidden = !words;
    return line;
}

function did(event, ctx) {
    const named = t(toolKey(event.step.tool));
    const label = named.startsWith('aiTool_') ? event.step.tool : named;
    const detail = /:\s*(.+)$/.exec(event.step.summary || '')?.[1] || '';
    const line = el('div', `anomalous-copilot-quiet${event.failed ? ' is-failed' : ''}`, [label, ctx.lens ? ctx.lens.words(detail, event.step) : detail].filter(Boolean).join(' · '));
    const sounds = audioResults(event.step, ctx); // a voice the AI had speak: play it right here
    return event.images.length || sounds ? aiRow('is-did', line, event.images.length ? pictures(event.images, ctx) : null, sounds) : line;
}

const DRAW = { you, ai, work, looked, run, ask, show, gate, mark, did };

/** What makes an event look the same: drawn again only when this changes. */
function signature(event, ctx) {
    const step = event.step || event.steps?.at(-1) || {};
    return JSON.stringify([event.type, event.key, step.state, step.answers, step.delivered, event.steps?.length, event.added?.length, event.changed,
        event.images?.length, event.type === 'run' && event.state === 'running' ? [Math.floor(Date.now() / 5000), event.step.progress?.percent, event.step.progress?.value, event.step.progress?.state] : 0,
        event.type === 'work' ? undoableCount(event.steps, ctx.entries) : 0,
        event.type === 'ask' ? event.asks.map(block => [...ctx.picked(event.step.id, block.id)]) : 0, event.panel?.closed, Boolean(ctx.lens), ctx.lens?.version]);
}

/** What the user handed the AI with the task (a canvas, a model, pictures): one line at the top. */
export function givenLine(task, ctx) {
    const about = Array.isArray(task?.about) ? task.about : [];
    const names = about.map(item => item?.label || item?.name || item?.title || item?.filename || item?.model_name || '').filter(Boolean);
    if (!names.length) return null;
    const line = el('div', 'anomalous-copilot-given');
    line.append(icon('tray', 14), el('span', '', t('copilotGiven')), ...names.map(name => el('span', 'anomalous-copilot-ref', ctx.lens ? ctx.lens.words(name) : name)));
    line.dataset.key = 'given';
    line.dataset.sign = JSON.stringify([names, Boolean(ctx.lens)]);
    return line;
}

/** Draws `events` into `box`, keeping each event's node while its signature holds. Returns the nodes by key. */
export function drawStream(box, events, ctx) {
    const kept = new Map([...box.children].map(node => [node.dataset.key, node]));
    const nodes = events.map((event) => {
        const sign = signature(event, ctx);
        const old = kept.get(event.key);
        if (old && old.dataset.sign === sign) return old;
        const drawn = (DRAW[event.type] || did)(event, ctx);
        drawn.dataset.key = event.key;
        drawn.dataset.sign = sign;
        drawn.classList.add('anomalous-copilot-event');
        return drawn;
    });
    nodes.forEach((node, at) => {
        if (box.children[at] !== node) box.insertBefore(node, box.children[at] || null);
    });
    while (box.children.length > nodes.length) box.lastElementChild.remove();
    return nodes;
}
