/**
 * The AI co-pilot's rules without DOM (ui_copilot*.js draw them): a task's record (api/ai_tasks.py) told
 * as a conversation a person follows, not as the AI's calls. What the user said, what the AI said, one
 * line for a stretch of work on the canvas (the nodes it added, the settings it changed, what it looked
 * at and which cards it read on the way), the pictures a run made, a question or an approval it waits for, and quiet lines for
 * the rest. Also what the user owes now (the turn), what the AI is doing now (the beat), and every
 * picture the task made, round by round. Words are locale keys with their values: the page says them.
 */

import { QUESTIONS, pictureKey, templateOf, uniquePictures } from './ai_task_view.js';
import { ACTIVE_SECONDS, floatState, gateOf } from './ai_float_state.js';
import { haltOf } from './ai_task_status.js';

const ASKS = [...QUESTIONS, 'plan']; // a plan card waits for the user's nod too
const GONE_SECONDS = 600; // an AI quiet for longer has most likely ended its turn
const WORK = new Set(['look', 'canvas', 'skill']); // the AI going about the work: told as one line

const list = value => (Array.isArray(value) ? value : []);
const panelOf = step => (step?.panel && typeof step.panel === 'object' ? step.panel : null);
const imagesOf = step => uniquePictures(list(step?.results).filter(result => result?.type === 'image' && result.filename));
const nodeId = change => /#([^#\s]+)$/.exec(String(change?.node || ''))?.[1] || null;
const nodeName = change => String(change?.node || '').replace(/\s*#[^#\s]+$/, '') || change?.type || '';

/** Failed steps that no later success made good (as ai_float_state.js unresolvedFailures counts them): their ids. */
export function unresolvedIds(steps) {
    const laterOk = new Set();
    const laterTools = new Set();
    const ids = new Set();
    for (const step of [...list(steps)].reverse()) {
        const target = step.recovery_target ?? null;
        const key = JSON.stringify([step.tool, target]);
        if (step.ok && (step.state == null || step.state === 'done')) {
            laterOk.add(key);
            laterTools.add(step.tool);
        } else if (!step.ok && step.state !== 'asking' && !laterOk.has(key) && !(target === null && laterTools.has(step.tool))) {
            ids.add(step.id);
        }
    }
    return ids;
}

/** The cards and advice the AI read in `steps` (api/ai_skills.py note_use), a step each, the latest reading of it. A pack only looked through counts when none of its cards was read. */
export function cardsRead(steps) {
    const found = new Map();
    for (const step of steps) if (step.kind === 'skill' && step.skill && step.skill !== 'cards') found.set(step.skill.replace(/^(pack:[^/:]+):.*$/s, '$1'), step);
    const parts = [...found.keys()].filter(name => name.startsWith('pack:') && name.includes('/'));
    return [...found].filter(([name]) => !parts.some(part => part.startsWith(`${name}/`))).map(([, step]) => step);
}

/** One stretch of work: what changed on the canvas (from the activity entries, else the steps' own words) and what was looked at. */
function workEvent(steps, entries, failed) {
    const added = [];
    const nodes = new Set();
    let changed = 0;
    let removed = 0;
    let wired = 0;
    const looks = [];
    for (const step of steps) {
        if (step.kind !== 'canvas') {
            const stage = step.stage || 'situation';
            if (step.kind !== 'skill' && !looks.includes(stage)) looks.push(stage);
            continue;
        }
        if (!step.ok) continue;
        const known = list(step.results).filter(result => result?.type === 'canvas' && entries?.get?.(result.activity));
        if (!known.length) {
            const named = /^(?:add_node|add_nodes):\s*(.+)$/.exec(step.summary || '')?.[1];
            if (named) added.push({ id: null, type: named, name: named });
            else if (['set_values', 'set_prompt', 'set_value'].includes(step.tool)) changed += 1;
            continue;
        }
        for (const result of known) {
            for (const change of list(entries.get(result.activity)?.detail?.changes)) {
                const id = nodeId(change);
                if (id) nodes.add(id);
                if (change.kind === 'added') added.push({ id, type: change.type, name: nodeName(change) });
                else if (change.kind === 'removed') removed += 1;
                else if (change.kind === 'wired') wired += 1;
                else changed += 1;
            }
        }
    }
    const canvas = steps.some(step => step.kind === 'canvas' && step.ok);
    const templates = [...new Map(steps.filter(step => step.ok).map(templateOf).filter(Boolean).map(item => [item.name, item])).values()];
    return { type: canvas ? 'work' : 'looked', key: `work:${steps[0].id}`, at: steps[0].at, steps, looks, read: cardsRead(steps), added, changed, removed, wired,
        nodes: [...nodes], templates, failed: steps.filter(step => failed.has(step.id)) };
}

/**
 * `task`'s record as the co-pilot tells it, oldest first. `entries`: activity entries by id (the canvas
 * changes' details), when read. Each event has a `key` (steady across redraws), a `type` and `at`.
 */
export function taskEvents(task, entries = new Map()) {
    const steps = list(task?.steps);
    const failed = unresolvedIds(steps);
    const events = [];
    let work = [];
    const flush = () => {
        if (work.length) events.push(workEvent(work, entries, failed));
        work = [];
    };
    for (const step of steps) {
        if (step.gate && step.state === 'asking') {
            flush();
            events.push({ type: 'gate', key: `gate:${step.id}`, at: step.at, step });
            continue;
        }
        if (WORK.has(step.kind)) {
            work.push(step);
            continue;
        }
        flush();
        const base = { key: `${step.kind}:${step.id}`, at: step.at, step };
        if (step.kind === 'user') {
            if (['user_message', 'user_pictures'].includes(step.tool)) events.push({ ...base, type: 'you', text: String(step.text || ''), refs: list(step.refs), images: imagesOf(step) });
            else events.push({ ...base, type: 'mark' }); // the user's own switches and choices: one quiet line each
        } else if (step.kind === 'note') {
            if (step.tool === 'report') events.push({ ...base, type: 'ai', text: String(step.text || ''), images: imagesOf(step) });
            else events.push({ ...base, type: 'mark', text: String(step.text || '') });
        } else if (step.kind === 'run') {
            events.push({ ...base, type: 'run', state: step.state || (step.ok ? 'done' : 'error'), images: imagesOf(step), read: cardsRead(steps.slice(0, steps.indexOf(step))), failed: failed.has(step.id) });
        } else if (step.kind === 'panel') {
            const panel = panelOf(step);
            if (!panel) continue;
            const asks = list(panel.blocks).filter(block => ASKS.includes(block?.type) && block.id); // a question with no id cannot be answered
            events.push({ ...base, type: asks.length ? 'ask' : 'show', panel, asks });
        } else if (step.kind === 'decision') {
            events.push({ ...base, type: 'mark', text: [step.decision?.title, step.decision?.decision || step.text].filter(Boolean).join(' → ') });
        } else if (step.kind === 'outside') {
            events.push({ ...base, type: 'mark', text: String(step.summary || '') });
        } else {
            events.push({ ...base, type: 'did', images: imagesOf(step), failed: failed.has(step.id) });
        }
    }
    flush();
    sayPicturesOnce(events);
    dropPicturesAbove(events);
    return switchesOnce(events);
}

/** The user's same switch flipped again and again in a row (privacy on, off, on…): one line, the latest, and how many times. */
function switchesOnce(events) {
    const out = [];
    for (const event of events) {
        const last = out.at(-1);
        if (event.type === 'mark' && last?.type === 'mark' && event.step.kind === 'user' && last.step.tool === event.step.tool) {
            out[out.length - 1] = { ...event, times: (last.times || 1) + 1 };
        } else {
            out.push(event);
        }
    }
    return out;
}

/** Whether a panel's title only repeats its question (whole, or cut short with "…"). */
export function sameWords(question, title) {
    const head = String(title || '').replace(/[…\s.]+$/, '');
    return Boolean(question && head) && String(question).startsWith(head);
}

/** Whether the bar right under the conversation says all of `event`: the approval or the question whose `turn` it is. One picked among pictures stays: they are up here. */
export function saidByTurn(event, turn) {
    if (!turn || event.step?.id !== turn.step.id) return false;
    if (event.type === 'gate') return turn.type === 'gate';
    const blocks = list(event.panel?.blocks);
    return event.type === 'ask' && blocks.length === 1 && ['choices', 'input'].includes(blocks[0].type)
        && (!event.panel.title || !blocks[0].question || sameWords(blocks[0].question, event.panel.title));
}

/** A report that shows again just what the runs right over it made keeps only its words. */
function dropPicturesAbove(events) {
    let made = new Set();
    for (const event of events) {
        if (['run', 'did'].includes(event.type)) event.images.forEach(image => made.add(pictureKey(image)));
        else if (event.type === 'ai') {
            const keys = new Set(event.images.map(pictureKey));
            if (event.text && keys.size && keys.size === made.size && [...keys].every(key => made.has(key))) event.images = [];
            made = new Set();
        } else if (['you', 'ask', 'show'].includes(event.type)) made = new Set();
    }
}

/**
 * The same pictures said once: when the AI shows pictures and then asks to pick among them, its message
 * keeps its words and the pictures stand only in the pick (`picturesBelow`).
 */
function sayPicturesOnce(events) {
    events.forEach((event, at) => {
        if (event.type !== 'ask') return;
        const items = new Set(event.asks.filter(block => block.type === 'picks').flatMap(block => list(block.items)).filter(item => item?.filename).map(pictureKey));
        if (!items.size) return;
        const before = events.slice(0, at).reverse().find(item => !['looked', 'mark'].includes(item.type));
        if (before?.type === 'ai' && before.images.length && before.images.every(image => items.has(pictureKey(image)))) before.picturesBelow = true;
    });
}

/** What the user owes now, first: a gate waiting for an OK, then the oldest question nobody answered; null for none. */
export function turnOf(task) {
    if (!task || task.ended || haltOf(task)) return null;
    const gate = gateOf(task);
    if (gate) return { type: 'gate', step: gate, key: `gate:${gate.id}` };
    for (const step of list(task.steps)) {
        const panel = panelOf(step);
        if (step.kind !== 'panel' || !panel || panel.closed) continue;
        const block = list(panel.blocks).find(item => ASKS.includes(item?.type) && item.id && !(step.answers || {})[item.id]);
        if (block) return { type: 'ask', step, block, key: `ask:${step.id}:${block.id}` };
    }
    return null;
}

const TOLD_WITHIN = 3; // a run that ends while a call of its AI waits for it: the AI hears of it in this time

/** The last run is over and its AI has not heard of it: 'waking' while its app brings it back (the command it left
 * waiting ended; api/ai_run_wake.py takes `woken` away when it does not come), 'ran' when it is the user's to tell it;
 * else null. */
function unheard(task, kind, at) {
    if (!['thinking', 'idle'].includes(kind)) return null;
    const run = list(task.steps).findLast(step => step.tool === 'run_workflow');
    if (!run || run.told || at - run.at - (run.ms || 0) / 1000 < TOLD_WITHIN) return null;
    if (run.woken && at - run.woken < ACTIVE_SECONDS) return 'waking';
    return run.call_ai ? 'ran' : null;
}

/**
 * What the AI is doing now, for the beat over the conversation: `kind` (ai_float_state.js floatState:
 * waiting, gate, run, tool, ask, thinking, idle, halt, done, error; or waking and ran, unheard), the step it is on, the seconds since
 * a run started, and whether it is busy (the beat moves).
 */
export function beatOf(task, at = Date.now() / 1000) {
    const state = floatState(task, at);
    const news = unheard(task, state.kind, at);
    if (news) return { kind: news, step: null, seconds: 0, busy: news === 'waking', progress: null };
    const busy = ['run', 'tool', 'thinking'].includes(state.kind);
    return { kind: state.kind, step: state.step, seconds: state.status?.seconds ?? 0, busy, progress: state.kind === 'run' ? state.step?.progress || null : null };
}

/** Whether the user has to bring an AI to `task`: none is on it yet (or again), or its AI has been quiet for ten minutes. */
export function needsAi(task, at = Date.now() / 1000) {
    const { kind, status } = floatState(task, at);
    if (unheard(task, kind, at) === 'waking') return false;
    return kind === 'waiting' || (kind === 'idle' && status.age > GONE_SECONDS);
}

/**
 * Words Anomalous keeps in both languages ("ComfyUI 运行出错 / The run failed"), in the page's one: the side with
 * Chinese characters for 'zh', the other for 'en'. Anything else as it is.
 */
export function oneLanguage(text, locale) {
    const words = String(text ?? '');
    const parts = words.split(' / ');
    if (parts.length !== 2) return words;
    const cjk = part => /[\u3400-\u9fff]/.test(part);
    if (cjk(parts[0]) === cjk(parts[1])) return words;
    const chinese = cjk(parts[0]) ? parts[0] : parts[1];
    const other = cjk(parts[0]) ? parts[1] : parts[0];
    return (String(locale || '').startsWith('zh') ? chinese : other).trim();
}

/** Every picture the task made, one round per run (or report) that made some, newest first: {key, at, images}. */
export function pictureRounds(task) {
    const rounds = [];
    for (const step of list(task?.steps)) {
        if (!['run', 'note'].includes(step.kind)) continue;
        const images = imagesOf(step);
        if (images.length) rounds.push({ key: step.id, at: step.at, images, step });
    }
    return rounds.reverse();
}

/** How many pictures `task` made (pictureRounds, counted once each). */
export const pictureCount = task => uniquePictures(pictureRounds(task).flatMap(round => round.images)).length;
