/**
 * The ways to start with an AI (「起手方式」) and the quick things to ask about the canvas in front, as
 * one table: what each is called, the sentence it puts in the box, where its work goes, and the words
 * that find it. The co-pilot's start (ui_copilot_home.js), its "/" list (ui_ai_slash_list.js), the canvas
 * card's start (ui_ai_float_start.js) and "/" in a task's message box all read it, so a start means the
 * same wherever it is pressed. A way to start travels with the words: "Draw what I say" works on a new tab
 * as its card promises, not on the canvas open now (startTaskOf). The last ones used are remembered in
 * this browser by name only, never the words (rememberStart).
 */

import { translate as t } from './locales.js';
import { EXAMPLES, STARTERS, VOICE } from './ui_ai_starter_sheet.js';

const RECENT_KEY = 'anomalous_ai_start_recent';
const RECENT = 2;
export const START_TRIGGER = /^[/\uff0f\u3001](.*)$/; // "/", and what a Chinese keyboard gives for that key

// The ways to start, easiest first; `words`: what else finds them, in either language whatever the window speaks.
const SCENES = {
    try: { words: '练习 试试 新手 示例 例子 practice example first test' },
    say: { words: '出图 画图 画 生成 文生图 新图 draw create generate picture text to image' },
    picture: { words: '改图 修图 图生图 换背景 编辑 放大 edit change image photo retouch upscale' },
    plan: { words: '批量 预设 对比 排队 跑图 安排 batch preset compare queue plan' },
    canvas: { words: '讲解 解释 看懂 explain understand' },
    private: { words: '隐私 保密 加密 隐藏 seal secret hide privacy', form: true },
    voice: { words: '配音 剧本 台词 朗读 声音 tts speech audio script read', form: true },
};

// What to ask about the canvas in front. `scene: 'picture'`: the canvas's newest picture goes along, the work to a new tab.
const ASKS = {
    error: { icon: 'alert', words: '报错 错误 失败 修复 error failed fix broken' },
    run: { icon: 'image', words: '出图 跑图 四张 抽卡 run four best' },
    upscale: { icon: 'expand', scene: 'picture', words: '放大 高清 清晰 upscale bigger hires' },
    change: { icon: 'pencil', scene: 'picture', words: '改图 修图 换背景 edit change picture' },
    again: { icon: 'reset', words: '再来 重跑 四张 抽卡 again more rerun' },
    more: { icon: 'expand', words: '放大 修脸 修手 高清 upscale face hand detailer' },
    fix: { icon: 'alert', words: '检查 修复 缺模型 连线 check repair missing' },
    explain: { icon: 'question', words: '讲解 解释 看懂 参数 explain how why' },
};

/** The ways to start for someone who knows them, the most used first; the practice run comes last. */
export const EVERY_START = ['say', 'picture', 'plan', 'canvas', 'private', 'voice', 'try'];

const cardOf = id => [...STARTERS, VOICE].find(card => card.id === id) || null;
const has = (table, id) => Object.prototype.hasOwnProperty.call(table, id);

/** Way to start `id` (a scene or an ask): {id, scene, ask, form, icon, name, words}, or null when there is none such. */
export function startOf(id) {
    if (has(SCENES, id)) return { id, scene: id, ask: false, form: Boolean(SCENES[id].form), icon: cardOf(id)?.icon || 'sparkle', name: t(`aiStart_${id}_title`), words: SCENES[id].words };
    if (has(ASKS, id)) return { id, scene: ASKS[id].scene || 'canvas', ask: true, form: false, icon: ASKS[id].icon, name: t(`copilotWish_${id}`), words: ASKS[id].words };
    return null;
}

/** The ready sentences of `id`, the first one first used. `why`: the failure's words, left out in privacy mode (`secret`). */
export function startSentences(id, { why = '', secret = false } = {}) {
    if (id === 'error') return [why && !secret ? t('aiCanvasWish_error', { why }) : t('aiCanvasWish_errorPlain')];
    if (has(ASKS, id)) return [t(`aiCanvasWish_${id}`)];
    if (id === 'try') return [t('aiStartTryTask')];
    if (id === 'canvas') return [t('aiCanvasWish_explain')];
    return (EXAMPLES[id] || []).map(key => t(key));
}

/** Whether the sentence of `id` is only an example of what to write (the user's own words stay) and not the ask itself. */
export const isExample = id => ['say', 'picture', 'plan'].includes(id);

/** At most three things worth asking first on a canvas like `sense` (ai_canvas_sense.js). */
export function canvasStarts(sense, newcomer = false) {
    if (sense.state === 'empty') return newcomer ? ['try', 'say', 'picture'] : ['say', 'picture', 'plan'];
    if (sense.state === 'failed') return ['error', 'run'];
    if (sense.state === 'picture') return ['upscale', 'change', 'again'];
    return ['run', 'fix', 'more'];
}

/** Everything there is to ask about this canvas, for the lists; nothing on an empty one. */
export function canvasAsks(sense) {
    if (sense.state === 'empty') return [];
    return [...(sense.state === 'failed' ? ['error'] : []), ...(sense.picture ? ['upscale', 'change', 'again'] : []), 'run', 'more', 'fix', 'explain']
        .filter((id, at, all) => !(id === 'run' && all.includes('again')));
}

/** The ways to start as rows for someone new; "Explain my canvas" only with something on it. */
export const newcomerStarts = sense => ['try', 'say', 'picture', 'plan', ...(sense.state === 'empty' ? [] : ['canvas']), 'private', 'voice'];

const plain = text => String(text || '').normalize('NFKC').toLowerCase().trim();

/** Whether what was typed after "/" finds `start` ({id, name, words}): by its name or its other words, Chinese or English. */
export function matchesStart(start, typed) {
    const wanted = plain(typed).split(/\s+/).filter(Boolean);
    const text = plain(`${start.name} ${start.id} ${start.words || ''}`);
    return wanted.every(word => text.includes(word));
}

/** Which of `starts` the words typed mean most likely: one whose name or id begins with them, else the first. */
export function likeliest(starts, typed) {
    const wanted = plain(typed);
    const at = wanted ? starts.findIndex(start => plain(start.name).startsWith(wanted) || start.id.startsWith(wanted)) : 0;
    return Math.max(0, at);
}

/**
 * The "/" list for what was typed: [{head (its locale key), starts}], the last one used first, then this
 * canvas's, then the ways to start. Empty groups are left out.
 */
export function startGroups(sense, typed = '', recent = recentStarts()) {
    const asks = canvasAsks(sense);
    const scenes = EVERY_START.filter(id => id !== 'canvas'); // "Explain each step" is among the canvas's
    const last = recent.find(id => asks.includes(id) || scenes.includes(id));
    return [['aiSlashLast', last ? [last] : []], ['aiSlashCanvas', asks.filter(id => id !== last)], ['aiSlashScenes', scenes.filter(id => id !== last)]]
        .map(([head, ids]) => ({ head, starts: ids.map(startOf).filter(start => matchesStart(start, typed)) }))
        .filter(group => group.starts.length);
}

/** "/" in a task's message box (ui_ai_mention.js): what to ask about the canvas, as ready sentences. A picture's own asks start a task of their own: left out. */
export function canvasCommands(sense, secret = false) {
    return canvasAsks(sense).filter(id => startOf(id).scene === 'canvas').map((id) => {
        const { name, icon, words } = startOf(id);
        const [fill] = startSentences(id, { why: sense.why, secret });
        return { id, name, icon, words, hint: '', fill };
    });
}

/** The last ways to start used in this browser, newest first: their names only. */
export function recentStarts() {
    try {
        const kept = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
        return Array.isArray(kept) ? kept.filter(id => has(SCENES, id) || has(ASKS, id)).slice(0, RECENT) : [];
    } catch { return []; }
}

export function rememberStart(id) {
    if (!startOf(id)) return;
    try { localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentStarts().filter(other => other !== id)].slice(0, RECENT))); } catch { /* this visit only */ }
}

/**
 * What to show above the starts' choices: 'wait' until the tasks were read (nothing is known yet, so
 * nothing is guessed), 'new' while no AI ever took a task, 'used' after; `read`: false, true or 'failed'.
 * An AI app that only looked around, as one does right after it was connected, has done nothing for them yet.
 */
export function familiarity(tasks, read = true) {
    if (read === false) return 'wait';
    if (read === 'failed' && !tasks.length) return 'used';
    return tasks.some(task => task.client && !onlyLooked(task)) ? 'used' : 'new';
}

/** A task an AI app began by itself and only looked in: no words of the user, no name (api/ai_tasks.py names one at its first real step). */
export const onlyLooked = task => Boolean(task.client) && task.title_from === 'auto' && !task.title;

/**
 * What a task started from the user's words is made of: {title, about, switches, note, refs}. With no way to
 * start, or one about the canvas, it works on the canvas open now (`tab`); the others on a new tab, that canvas
 * untouched. In privacy mode its name is a plain "Private task", the words go as its first message (parts
 * marked to hide sealed there) and a picture goes with them, not by name.
 */
export function startTaskOf(id, text, { secret = false, refs = [], tab = { path: '', name: '' } } = {}) {
    const scene = startOf(id)?.scene || 'canvas';
    const here = scene === 'canvas';
    let about = here && tab.path ? [{ type: 'canvas', tab: tab.path, label: tab.name }] : [];
    let brought = refs;
    const extra = scene === 'plan' ? t('aiStartPlanNote') : '';
    const switches = { canvas: here ? 'current' : 'new' };
    if (secret) return { title: t('copilotPrivateTaskTitle'), about, switches: { privacy: true, ...switches }, note: [text, extra].filter(Boolean).join('\n'), refs: brought };
    const first = scene === 'picture' && refs.find(ref => ref.kind === 'pictures');
    if (first) {
        about = [{ type: 'image', image: first.id, label: first.label }]; // with its settings, as the "Change a picture" card hands it
        brought = refs.filter(ref => ref !== first);
    }
    return { title: text, about, switches, note: extra, refs: brought };
}

/** Opens way to start `id` as its full form on the AI page, AMB's window opened for it; `seed`: {text, picture} typed or picked so far. */
export async function openStartForm(owner, id, seed = null) {
    if (!owner) return;
    if (startOf(id)?.form) rememberStart(id);
    owner.show?.({ page: 'ai' });
    // Loaded when used: the workbench imports the co-pilot's parts (tests/load_order.mjs).
    (await import('./ui_ai_workbench.js')).openAiStarter(owner, id, null, seed);
}
