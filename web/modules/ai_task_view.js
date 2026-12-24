/**
 * The AI workbench's rules without DOM (ui_ai_workbench.js and ui_ai_chain.js draw them): which
 * steps fold together, what each tool is called, what a task counts, and where a result leads. A task
 * and its steps are api/ai_tasks.py's shapes.
 */

/** The kinds of step, in the order a task's counts name them. */
export const KINDS = ['panel', 'user', 'decision', 'canvas', 'run', 'speech', 'download', 'scan', 'show', 'note', 'act', 'outside', 'skill', 'look'];

/** The kinds of panel block that ask the user something (ui_ai_panel.js draws them). */
export const QUESTIONS = ['choices', 'input', 'picks', 'prompts'];

/** The steps of `task` that drew a panel. */
export const panelSteps = task => (task?.steps || []).filter(step => step.kind === 'panel' && step.panel);

/** The questions nobody answered yet, the newest panel's first: [{step, block}]. `kinds`: the blocks that count. */
export function openAsks(task, kinds = QUESTIONS) {
    const out = [];
    for (const step of [...panelSteps(task)].reverse()) {
        if (step.panel.closed) continue;
        for (const block of step.panel.blocks || []) {
            if (kinds.includes(block?.type) && block.id && !(step.answers || {})[block.id]) out.push({ step, block }); // no id: nobody can answer it
        }
    }
    return out;
}

/** The locale key naming a step's tool. */
export function toolKey(tool) {
    return `aiTool_${String(tool || '').replace(/[^a-z_]/g, '')}`;
}

/** The ComfyUI template a step opened or ran (api/official_templates.py `used`), else null. */
export const templateOf = step => (Array.isArray(step?.results) ? step.results : []).find(result => result?.type === 'template' && result.name) || null;

/** A template's name in `locale` ('zh' or 'en'). */
export const templateName = (template, locale = 'en') => template?.title?.[locale] || template?.title?.en || template?.name || '';

/**
 * What a step was about: its summary without the tool's name ("place_combo: K" → "K"); for a template, its name in
 * `locale` (the summary holds the "official:…" name the AI used).
 */
export function stepDetail(step, locale = 'en') {
    const template = templateOf(step);
    if (template) return templateName(template, locale);
    const summary = String(step?.summary || '');
    const tool = String(step?.tool || '');
    return summary.startsWith(`${tool}: `) ? summary.slice(tool.length + 2) : (summary === tool ? '' : summary);
}

/**
 * 'waiting' for a task the user started that no AI took yet, 'asks' while a question of the
 * AI's waits for the user, 'live' while the AI works (or a run
 * it started goes on), 'error' when a step failed, else 'done'.
 */
export function taskState(summary) {
    if (summary?.waiting) return 'waiting';
    if (summary?.halted) return summary.paused ? 'paused' : 'halted'; // the user's halt or pause stands (api/ai_task_handoff.py halted): nothing is asked of them
    if (summary?.asks) return 'asks';
    if (summary?.live) return 'live';
    return summary?.errors ? 'error' : summary?.ended ? 'done' : 'idle';
}

/** A task's counts for its row: changes, pictures, sounds… as `[{ key, values }]` (only those it has). */
export function taskCounts(summary) {
    const kinds = summary?.kinds || {};
    const counts = [
        ['aiCountAsks', summary?.asks], ['aiCountCanvas', kinds.canvas], ['aiCountImages', summary?.images], ['aiCountSpeech', kinds.speech],
        ['aiCountDownload', kinds.download], ['aiCountScan', kinds.scan], ['aiCountOutside', kinds.outside], ['aiCountErrors', summary?.errors],
    ];
    return counts.filter(([, count]) => count > 0).map(([key, count]) => ({ key, values: { count } }));
}

/**
 * What a task made, for the results on "Panels & results", each thing once: `runs` (the steps that
 * brought pictures, newest first, with their pictures), the combos placed, the models used, the
 * downloads, the sounds, and `canvas`, how many canvas changes.
 */
export function taskOutputs(task) {
    const out = { runs: [], combos: [], models: [], downloads: [], audio: [], canvas: 0 };
    const seen = new Set();
    const first = key => !seen.has(key) && Boolean(seen.add(key));
    for (const step of task?.steps || []) {
        const pictures = [];
        for (const result of step.results || []) {
            if (result.type === 'image') {
                if (result.filename && first(`image ${pictureKey(result)}`)) pictures.push(result);
            } else if (result.type === 'combo') {
                if (first(`combo ${result.name}`)) out.combos.push(result);
            } else if (result.type === 'model') {
                if (first(`model ${result.model_id}`)) out.models.push(result);
            } else if (result.type === 'download') {
                if (result.file && first(`download ${result.file}`)) out.downloads.push(result);
            } else if (result.type === 'audio') {
                if (first(`audio ${result.file}`)) out.audio.push(result);
            } else if (result.type === 'canvas') out.canvas += 1;
        }
        if (pictures.length) out.runs.unshift({ step, pictures });
    }
    return out;
}

/** How many things `outputs` (taskOutputs) holds: what the task made, not its canvas changes. */
export function outputCount(outputs) {
    return outputs.runs.reduce((sum, run) => sum + run.pictures.length, 0)
        + outputs.combos.length + outputs.models.length + outputs.downloads.length + outputs.audio.length;
}

/** The newest output picture of `outputs` still there, as the keep menu takes it: what Results keeps from. */
export function newestPicture(outputs) {
    for (const run of outputs.runs) {
        const image = run.pictures.find(result => !result.gone && outputPicture(result));
        if (image) return outputPicture(image);
    }
    return null;
}

/** The activity log entries a task's steps show: the AI's canvas changes and the user's own. */
export function activityIds(task) {
    return (task?.steps || []).flatMap(step => [
        ...(step.results || []).filter(result => result.type === 'canvas').map(result => result.activity),
        ...(step.tool === 'user_activity' && step.activity ? [step.activity] : []),
    ]);
}

/** The address ComfyUI's /view serves an output picture or sound at. */
export function outputUrl(result) {
    if (result?.preview_url) return result.preview_url;
    const params = new URLSearchParams({ filename: result.filename, subfolder: result.subfolder || '', type: result.folder || 'output' });
    return `/view?${params}`;
}

export function isVideo(result) {
    return /\.(mp4|webm)$/i.test(String(result?.filename || ''));
}

/** Only output pictures can enter the gallery's parameter and keep workflows. */
export function outputPicture(result) {
    if (!result?.filename || isVideo(result) || (result.folder && result.folder !== 'output')) return null;
    if (!/\.(png|jpe?g|webp|gif)$/i.test(result.filename)) return null;
    return { type: 'output', filename: result.filename, subfolder: result.subfolder || '' };
}

export const pictureKey = image => JSON.stringify([image.folder || 'output', image.subfolder || '', image.filename]);

/** One file may be mentioned by both a run and a report; keep its first position. */
export function uniquePictures(images) {
    const seen = new Set();
    return (images || []).filter(image => {
        if (!image?.filename) return false;
        const key = pictureKey(image);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

/** What a view larger than a thumbnail shows of an output picture: itself, or a 4096 px copy of a very large one (gallery_routes.py output_preview). */
export function pictureShown(result) {
    if (result?.preview_url) return result.preview_url;
    const source = outputPicture(result);
    return source ? `/anomalous/output_preview?${new URLSearchParams({ filename: source.filename, subfolder: source.subfolder })}` : outputUrl(result);
}

/** Thumbnails for output pictures; other media retain their actual ComfyUI address. */
export function picturePreview(result) {
    if (result?.preview_url) return result.preview_url;
    const source = outputPicture(result);
    return source ? `/anomalous/output_thumbnail?${new URLSearchParams({ filename: source.filename, subfolder: source.subfolder })}` : outputUrl(result);
}

/** How long a step took, as `{ key, values }`, or null for quick ones. */
export function duration(ms) {
    if (!(ms >= 1000)) return null;
    const seconds = Math.round(ms / 1000);
    return seconds < 60 ? { key: 'aiSeconds', values: { count: seconds } } : { key: 'aiMinutes', values: { count: Math.round(seconds / 60) } };
}
