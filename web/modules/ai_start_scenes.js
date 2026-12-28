/**
 * The ways to start with an AI (「起手方式」) and the quick things to ask about the canvas in front, as
 * one table: what each is called, the sentence it puts in the box, where its work goes, and the words
 * that find it. The co-pilot's start (ui_copilot_home.js), its "/" list (ui_ai_slash_list.js), the canvas
 * card's start (ui_ai_float_start.js) and "/" in a task's message box all read it, so a start means the
 * same wherever it is pressed. A way to start travels with the words: "Draw what I say" works on a new tab
 * as its strip promises, not on the canvas open now (startTaskOf). The last ones used are remembered in
 * this browser by name only, never the words (rememberStart).
 */

import { translate as t } from './locales.js';

const RECENT_KEY = 'anomalous_ai_start_recent';
const RECENT = 2;
export const START_TRIGGER = /^[/\uff0f\u3001](.*)$/; // "/", and what a Chinese keyboard gives for that key

// The ways to start, easiest first; `words`: what else finds them, in either language whatever the window speaks; `sure`:
// what the start makes sure of (`copilotStartSure_*`); `examples`: ready sentences; `scene`: it works as that one does (a
// picture goes along); `form`: it has a page of its own to fill in.
const SCENES = {
    say: { icon: 'pencil', sure: ['newTab', 'download'], examples: ['aiStartSayEx1', 'aiStartSayEx2', 'aiStartSayEx3'], words: '出图 画图 画 生成 文生图 新图 draw create generate picture text to image' },
    picture: { icon: 'image', sure: ['original', 'newTab'], examples: ['aiStartHowEx1', 'aiStartHowEx2', 'aiStartHowEx3'], words: '改图 修图 图生图 换背景 编辑 放大 edit change image photo retouch upscale' },
    like: { icon: 'copy', scene: 'picture', examples: ['aiStartLikeEx1', 'aiStartLikeEx2'], words: '同款 类似 画风 变体 再来 like similar variation style more' },
    plan: { icon: 'workflows', sure: ['newTab', 'saved'], examples: ['aiStartPlanEx1', 'aiStartPlanEx2', 'aiStartPlanEx3'], words: '批量 预设 对比 排队 跑图 安排 batch preset compare queue plan' },
    models: { icon: 'models', sure: ['download'], examples: ['aiStartModelsEx1', 'aiStartModelsEx2', 'aiStartModelsEx3'], words: '模型 lora 推荐 哪个 缺 下载 model which recommend download' },
    private: { icon: 'lock', words: '隐私 保密 加密 隐藏 seal secret hide privacy', form: true },
    voice: { icon: 'mic', words: '配音 剧本 台词 朗读 声音 tts speech audio script read', form: true },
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

/** The ways to start, the most used first. */
export const EVERY_START = Object.keys(SCENES);

const has = (table, id) => Object.prototype.hasOwnProperty.call(table, id);

/** Way to start `id` (a scene or an ask): {id, scene, ask, form, icon, name, words}, or null when there is none such. */
export function startOf(id) {
    if (has(SCENES, id)) return { id, scene: SCENES[id].scene || id, ask: false, form: Boolean(SCENES[id].form), icon: SCENES[id].icon, name: t(`aiStart_${id}_title`), words: SCENES[id].words };
    if (has(ASKS, id)) return { id, scene: ASKS[id].scene || 'canvas', ask: true, form: false, icon: ASKS[id].icon, name: t(`copilotWish_${id}`), words: ASKS[id].words };
    return null;
}

/** The ready sentences of `id`, the first one first used. `why`: the failure's words, left out in privacy mode (`secret`). */
export function startSentences(id, { why = '', secret = false } = {}) {
    if (id === 'error') return [why && !secret ? t('aiCanvasWish_error', { why }) : t('aiCanvasWish_errorPlain')];
    if (has(ASKS, id)) return [t(`aiCanvasWish_${id}`)];
    return (SCENES[id]?.examples || []).map(key => t(key));
}

/** What the start needs to know from the server (the app that came last, base models, saved workflows); null from an older server. */
export function readStarters() {
    return fetch('/anomalous/ai_starters').then(response => (response.ok ? response.json() : null)).catch(() => null);
}

/** What scene `id` makes sure of; "asks before downloads" only while the gates do. */
export const sureOf = (id, data) => (SCENES[id].sure || []).filter(tag => tag !== 'download' || data?.download_asks);

/** What scene `id` needs here and whether it is there: {ok, text} each; none before `data` is read. */
export function readyLines(id, data) {
    const line = (count, some, none) => [{ ok: count > 0, text: count > 0 ? t(some, { count }) : t(none) }];
    if (data && ['say', 'models', 'private'].includes(id)) return line(data.models, 'aiStartReadyModels', 'aiStartReadyNoModels');
    if (data && id === 'plan') return line(data.workflows?.length || 0, 'aiStartReadyWorkflows', 'aiStartReadyNoWorkflows');
    return [];
}

/** Whether the sentence of `id` is only an example of what to write (the user's own words stay) and not the ask itself. */
export const isExample = id => ['say', 'picture', 'plan', 'models'].includes(id);

/** What to do with a picture that is in the box already. */
export const PICTURE_STARTS = ['upscale', 'change', 'like'];

/** At most three things worth asking first on a canvas like `sense` (ai_canvas_sense.js). */
export function canvasStarts(sense) {
    if (sense.state === 'empty') return ['say', 'picture', 'plan'];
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
    const last = recent.find(id => asks.includes(id) || EVERY_START.includes(id));
    return [['aiSlashLast', last ? [last] : []], ['aiSlashCanvas', asks.filter(id => id !== last)], ['aiSlashScenes', EVERY_START.filter(id => id !== last)]]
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

const NAME_CHARS = 80; // of a task's name (api/ai_tasks.py MAX_TITLE)

/**
 * What a task started from the user's words is made of: {title, about, switches, note, refs}. With no way to
 * start, or one about the canvas, it works on the canvas open now (`tab`); the others on a new tab, that canvas
 * untouched. In privacy mode its name is a plain "Private task", the words go as its first message (parts
 * marked to hide sealed there) and a picture goes with them, not by name. `things`: what was handed over with
 * them (ui_ai_handoff.js handOver) or picked for them (ui_copilot_home_things.js): what the task is about where it says
 * so, else (or with a note of the user's) named in its first message. Words longer than a name go whole as that message too.
 */
export function startTaskOf(id, words, { secret = false, refs = [], things = [], tab = { path: '', name: '' } } = {}) {
    const text = `${words}${things.map(thing => thing.say || '').join('')}`;
    const scene = startOf(id)?.scene || 'canvas';
    const here = scene === 'canvas';
    let about = [...things.map(thing => thing.about).filter(Boolean), ...(here && tab.path ? [{ type: 'canvas', tab: tab.path, label: tab.name }] : [])];
    let brought = refs;
    const extra = scene === 'plan' ? t('aiStartPlanNote') : '';
    const switches = { canvas: here ? 'current' : 'new' };
    if (secret) {
        return { title: t('copilotPrivateTaskTitle'), about: about.filter(item => item.type === 'canvas'), switches: { privacy: true, ...switches },
            note: [text, extra].filter(Boolean).join('\n'), refs: [...thingRefs(things), ...brought] };
    }
    const first = scene === 'picture' && refs.find(ref => ref.kind === 'pictures');
    if (first) {
        about = [...about, { type: 'image', image: first.id, label: first.label }]; // with its settings
        brought = refs.filter(ref => ref !== first);
    }
    const whole = text.length > NAME_CHARS ? text : '';
    return { title: text, about, switches, note: [whole, extra].filter(Boolean).join('\n'), refs: [...thingRefs(things.filter(thing => !thing.about || thing.ref?.note)), ...brought] };
}

/** What was handed over, as a message names it ("@", api/ai_message_refs.py). */
export const thingRefs = things => things.map(thing => thing.ref).filter(Boolean);

/** Opens way to start `id` as its full form on the AI page, AMB's window opened for it, with what is written so far (ai_start_draft.js). */
export async function openStartForm(owner, id) {
    if (!owner) return;
    if (startOf(id)?.form) rememberStart(id);
    owner.show?.({ page: 'ai' });
    // Loaded when used: the workbench imports the co-pilot's parts (tests/load_order.mjs).
    (await import('./ui_ai_workbench.js')).openAiForm(owner, id);
}
