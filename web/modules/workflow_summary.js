/**
 * A workflow's flow (recipe_flow.js) said in short: the one-line values on its boxes in the flow
 * (a stage's steps or part of a split, an enlargement and redraw; a LoRA's or a control's
 * strength; a video's frames and frame rate on its save) and, for a workflow or preset nobody
 * wrote notes for, a sentence or two of what it does: each stage that runs with its model (when it
 * changes), steps, enlargement and redraw, then the LoRAs, controls and finishing nodes, and what
 * it saves. Only what the flow read is said; a value it could not read is left out. Model names
 * come from `nameOf(file)` (the page names them through model_names.js).
 */

import { translate as t } from './locales.js';
import { shortName, stageMark } from './recipe_flow.js';
import { partName } from './node_labels.js';

/** A number as it is shown: at most two decimals, no trailing zeros. */
export const shortNumber = value => String(Math.round(value * 100) / 100);

/**
 * A stage's job: base / continue / upscale, by what the flow puts out (flow.media) and what the base
 * starts from: a picture it edits or draws after, a video from a picture, a sound it changes, a 3D model.
 */
export function stageJob(stage, flow) {
    const media = flow?.media || (flow?.video ? 'video' : 'picture');
    if (stage.kind && stage.kind !== 'base' && (media === 'audio' || media === '3d')) return t('workflowFlow_continueOther');
    if (stage.kind && stage.kind !== 'base') return t(`workflowFlow_${stage.kind}`);
    const from = stage.input || stage.reference;
    const job = {
        picture: stage.input === 'picture' ? 'baseEdit' : stage.reference === 'picture' ? 'baseRef' : 'base',
        video: from === 'video' ? 'baseVideoEdit' : from === 'picture' ? 'baseVideoFromPicture' : 'baseVideo',
        audio: from === 'audio' ? 'baseAudioEdit' : 'baseAudio',
        '3d': from === 'picture' ? 'base3dFromPicture' : 'base3d',
    }[media];
    return t(`workflowFlow_${job || 'base'}`);
}

/** Its steps or the part of a split it runs, when known. */
function stepsText(stage, long) {
    if (stage.window) return t(long ? 'workflowFlowWindow' : 'workflowFlowTagWindow', { from: stage.window[0], to: stage.window[1] });
    if (stage.unknownSplit || stage.steps === undefined) return '';
    return t(long ? 'workflowFlowSteps' : 'workflowFlowTagSteps', { steps: stage.steps });
}

/** The values one sees on a stage's box: an enlargement's scale and redraw, else its steps (and a redraw under 1). */
export function stageTag(stage) {
    if (stage.state !== 'run') return t('workflowFlowNotRun');
    const redraw = stage.denoise !== undefined && stage.denoise < 1 ? t('workflowFlowDenoise', { value: shortNumber(stage.denoise) }) : '';
    if (stage.kind === 'upscale') {
        const scale = typeof stage.upscale === 'number' ? `×${shortNumber(stage.upscale)}` : '';
        if (scale || redraw) return [scale, redraw].filter(Boolean).join(' · ');
    }
    return [stepsText(stage, false), redraw].filter(Boolean).join(' · ');
}

/** The value on a part's box: its strength. */
export const partTag = part => (typeof part.strength === 'number' ? shortNumber(part.strength) : '');

/** What a video's save box says: its frames and frame rate. */
export function videoTag(video) {
    if (!video) return '';
    return [video.frames !== undefined && t('workflowFlowFrames', { count: video.frames }), video.fps && `${shortNumber(video.fps)}fps`].filter(Boolean).join(' · ');
}

/** A stage in the summary: its number and job, with its model when it differs from the stage before. */
function stageText(stage, before, flow, nameOf, numbered) {
    const facts = [];
    if (stage.model && stage.model !== before?.model) facts.push(nameOf(stage.model));
    if (!stage.model && !before) facts.push(t('workflowFlowNoModel'));
    if (stage.kind === 'upscale' && typeof stage.upscale === 'number') facts.push(`×${shortNumber(stage.upscale)}`);
    else {
        const steps = stepsText(stage, true);
        if (steps) facts.push(steps);
    }
    if (stage.denoise !== undefined && stage.denoise < 1) facts.push(t('workflowFlowDenoise', { value: shortNumber(stage.denoise) }));
    const job = numbered ? `${stageMark(stage.n)} ${stageJob(stage, flow)}` : stageJob(stage, flow);
    return facts.length ? t('workflowSumStage', { job, facts: facts.join(' · ') }) : job;
}

/**
 * The sentence or two for `flow`: its stages that run, then what they use and save. '' when it has
 * no stage that runs. nameOf(file): how a model file is called (its file name by default).
 */
export function flowSummary(flow, nameOf = shortName) {
    const running = flow.stages.filter(stage => stage.state === 'run');
    if (!running.length) return '';
    const numbered = flow.stages.length > 1;
    const chain = running.map((stage, at) => stageText(stage, running[at - 1], flow, nameOf, numbered)).join(' → ');
    const used = flow.parts.filter(part => part.on);
    const loras = used.filter(part => part.kind === 'lora');
    const uses = [
        ...(loras.length > 2 ? [t('workflowSumLoras', { count: loras.length })]
            : loras.map(part => `LoRA ${nameOf(part.file) || part.name}${partTag(part) ? ` ${partTag(part)}` : ''}`)),
        ...used.filter(part => part.kind === 'control').map(part => t('workflowSumControl', { name: part.file ? nameOf(part.file) : part.name, strength: partTag(part) }).trim()),
    ];
    const post = used.filter(part => part.kind === 'post').map(part => partName(part, flow));
    const out = flow.video
        ? [t('workflowSumVideo'), videoTag(flow.video), flow.video.seconds && t('workflowSumSeconds', { value: shortNumber(flow.video.seconds) })].filter(Boolean).join(' · ')
        : flow.media === 'audio' || flow.media === '3d' ? t(flow.media === 'audio' ? 'workflowSumAudio' : 'workflowSum3d')
            : flow.saves ? t('workflowFlowSaves', { count: flow.saves }) : '';
    const unrun = flow.stages.length - running.length;
    const tail = [
        uses.length && t('workflowSumUses', { list: uses.join(t('workflowSumAnd')) }),
        post.length && t('workflowSumPost', { list: post.join(t('workflowSumAnd')) }),
        out,
        unrun && t('workflowSumUnrun', { count: unrun }),
    ].filter(Boolean);
    const end = t('workflowSumEnd');
    const rest = tail.join(t('workflowSumComma'));
    return `${chain}${end}${rest ? `${t('workflowSumGap')}${rest[0].toUpperCase()}${rest.slice(1)}${end}` : ''}`;
}
