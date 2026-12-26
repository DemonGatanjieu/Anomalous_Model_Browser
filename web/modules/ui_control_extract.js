/**
 * Reading a pose or a depth map out of a picture, from wherever it is asked: the control library (pick, drop, paste),
 * a Gallery card, a Load Image on the canvas. Each run has a small line at the foot of the page with how it goes and
 * Cancel; what it gives is saved in the library right away. Also keeps what a canvas node already read, with no run.
 */
import { app } from '../../../scripts/app.js';
import { translate as t } from './locales_control.js';
import { extractWays, firstDownload, keepResult, pictureUrl, runExtract, stagePicture } from './control_extract.js';
import { isPicture, loadedPicture, readyResult } from './control_outputs.js';
import { rememberPhoto } from './control_photos.js';
import { icon } from './ui_ai_icons.js';
import { anomalousConfirm } from './ui_dialog.js';
import { el } from './ui_dom.js';
import { openExtractWays } from './ui_extract_way.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { BLANK, placedPose } from './pose_library.js';
import { pictureOf } from './pose_use.js';

const SLOW_MS = 20000;
const MAX_BYTES = 32 * 1024 * 1024;
const REASONS = ['pack', 'off', 'source', 'gone', 'workflow', 'no_input', 'inputs', 'no_output', 'outputs', 'nodes', 'refused',
    'unreachable', 'memory', 'failed', 'empty', 'nobody'];
/** Reasons the way itself is at fault for: the message offers its window. */
const WAY_REASONS = new Set(['pack', 'off', 'workflow', 'no_input', 'inputs', 'no_output', 'outputs', 'nodes']);

/** What an asset is called: its picture's name, or a plain one where that is only AMB's own fingerprint. */
const nameOf = (image, kind) => /(?:^|\/)amb_(?:pose|depth|draft)_[0-9a-f]+\./.test(image) ? t('controlTab_' + kind) : image.split('/').pop().replace(/\.[^.]+$/, '').slice(0, 60);

function words(error) {
    if (REASONS.includes(error.reason)) return t('extractFail_' + error.reason, { detail: error.detail || '' }).replace(/[：:]\s*$/, '');
    if (error.status === 403) return t(/sandbox/i.test(`${error.reason} ${error.message}`) ? 'poseSandbox' : 'poseLocalOnly');
    return t('extractFail_failed', { detail: error.message });
}

function sayFailure(owner, kind, error) {
    console.warn('[AMB] Extraction failed:', error);
    showWorkbenchToast(words(error), WAY_REASONS.has(error.reason) ? { label: t('extractRetryLoad'), run: () => openExtractWays(owner, kind) } : null);
}

/** One line at the foot of the page while a picture is read. */
function progressLine(kind, name, onCancel) {
    let list = document.querySelector('.anomalous-extract-jobs');
    if (!list) {
        list = el('div', 'anomalous-extract-jobs');
        list.setAttribute('role', 'status');
        document.body.append(list);
    }
    const line = el('div', 'anomalous-extract-job');
    const what = el('strong', 'anomalous-extract-job-what', t('extractRun_' + kind));
    const how = el('span', 'anomalous-extract-job-how', name);
    const cancel = el('button', 'anomalous-extract-job-cancel', t('dialogCancel'));
    cancel.type = 'button';
    cancel.onclick = () => { cancel.disabled = true; onCancel(); };
    line.append(icon('thinking', 18), what, how, cancel);
    list.append(line);
    const started = Date.now();
    return {
        say(state) {
            how.textContent = state.state === 'queued' && state.ahead ? t('extractQueued', { n: state.ahead })
                : state.state === 'running' && Date.now() - started > SLOW_MS ? t('extractSlow') : name;
        },
        close() {
            line.remove();
            if (!list.childElementCount) list.remove();
        },
    };
}

/** Asset `id` in the control library, chosen or (`then === 'edit'`) in its editor; the library opens for it when it is closed.
 * `placed` ({pose, node}): in its editor as it lies on the canvas. */
function showAsset(owner, id, then, placed = null) {
    if (!owner) return;
    if (owner.showControlAsset) return owner.showControlAsset(id, then, placed);
    owner.controlWish = { id, then, placed };
    owner.show({ page: 'poses' });
}

/** The skeleton AMB put into Load Image `node`, back in the editor to be changed: its picture says which pose it is. The library's
 * button then puts it back into the same node. `show`: the library that asks, when it is no page of `owner`. */
export async function editPlaced(owner, node, show = (...wish) => showAsset(owner, ...wish)) {
    try {
        const pose = await placedPose(pictureOf(node));
        await show(pose.id || BLANK, 'edit', { pose, node });
    } catch (error) {
        showWorkbenchToast(error.status === 404 ? t('posePlacedGone') : error.status === 400 ? t('posePlacedUnread') : t('poseFailed', { error: error.message }));
    }
}

/** The asset saved: the library takes it when it asked (`onSaved`), else a message with a way to it. */
function finish(owner, kind, { saved, dropped }, photo, onSaved) {
    if (photo) rememberPhoto(saved.id, photo);
    if (onSaved) {
        if (dropped) showWorkbenchToast(t('extractDropped'));
        return onSaved(saved);
    }
    showWorkbenchToast(t(dropped ? 'extractDropped' : 'extractDone_' + kind), { label: t(saved.editable ? 'extractEdit' : 'extractSee'),
        run: () => showAsset(owner, saved.id, saved.editable ? 'edit' : 'choose') });
}

/**
 * Read `kind` ("pose" or "depth") from a `file` of the user's or a picture ComfyUI has (`source`: {type, image}).
 * `onSaved(asset)` when the library itself asked. Nothing is thrown: what went wrong is said on the page.
 */
export async function extractPicture(owner, { kind, file = null, source = null, onSaved = null }) {
    if (file && (!isPicture(file.name) || file.size > MAX_BYTES || !file.size)) return showWorkbenchToast(t('extractBadFile'));
    const stop = new AbortController();
    let line;
    try {
        const way = (await extractWays(stop.signal))[kind];
        if (!way.own && !way.builtin.usable) throw Object.assign(new Error('pack'), { reason: 'pack', detail: way.builtin.pack });
        const size = firstDownload(way);
        if (size && !await anomalousConfirm(t('extractFirstBody', { size }), t('extractFirstTitle'), { okLabel: t('extractFirstGo') })) return;
        const title = nameOf(file ? file.name : source.image, kind);
        line = progressLine(kind, title, () => stop.abort());
        const from = source || await stagePicture(file);
        const answer = await runExtract({ kind, source: from, way, signal: stop.signal, onState: line.say });
        const kept = await keepResult(answer, { title, source: from });
        finish(owner, kind, kept, pictureUrl(from), onSaved);
    } catch (error) {
        if (error.reason === 'cancelled' || stop.signal.aborted) showWorkbenchToast(t('extractCancelled'));
        else sayFailure(owner, kind, error);
    } finally {
        line?.close();
    }
}

/** The picture of the Load Image `node` on the canvas. */
export const extractFromNode = (owner, node, kind) => extractPicture(owner, { kind, source: loadedPicture(node) });

/** What a pose or depth node on the canvas gave on its last run, into the library as it is. */
export async function keepNodeResult(owner, node) {
    const ready = readyResult(node, app.nodeOutputs);
    if (!ready) return showWorkbenchToast(t('extractKeepNone'));
    try {
        const kept = await keepResult(ready, { title: ready.source ? nameOf(ready.source.image, ready.kind) : t('controlTab_' + ready.kind), source: ready.source });
        finish(owner, ready.kind, kept, ready.source && pictureUrl(ready.source));
    } catch (error) {
        sayFailure(owner, ready.kind, error);
    }
}
