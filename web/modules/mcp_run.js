// ComfyUI's own words when it refuses a prompt (which node, what is wrong), not just "failed".
const reason = failure => String((failure?.response && failure.toString?.()) || failure?.message || failure).slice(0, 800);

/** The same refusal as data (the frontend's PromptExecutionError.response), for the server to say what to do next (run_refusal.py). */
const refusal = failure => {
    const response = failure?.response;
    if (!response || typeof response !== 'object') return null;
    const top = typeof response.error === 'string' ? { message: response.error } : (response.error || {});
    const nodes = Object.entries(response.node_errors || {}).slice(0, 12).flatMap(([node, item]) => (item?.errors || []).slice(0, 4).map(error => ({
        node, class_type: item?.class_type, type: error?.type, message: error?.message, details: String(error?.details ?? '').slice(0, 200),
        input: error?.extra_info?.input_name, value: error?.extra_info?.received_value == null ? undefined : String(error.extra_info.received_value).slice(0, 120),
    })));
    return { type: top.type, message: top.message, details: String(top.details ?? '').slice(0, 300), nodes };
};

const SEEDS = ['seed', 'noise_seed'];

/**
 * For a batch of tries: each seed held "fixed" counts up instead while the batch is queued (the
 * native control moves it per prompt), so N tries are N pictures, not one prompt ComfyUI runs
 * once; nodes in `keep` stay as they are. Returns the undo: each control and seed as they were.
 */
export function varySeeds(graph, keep = []) {
    const held = [];
    for (const node of graph?._nodes || []) {
        if (keep.includes(String(node.id))) continue; // the base the user picked stays under every try
        for (const widget of node.widgets || []) {
            const control = SEEDS.includes(widget.name) ? widget.linkedWidgets?.find(item => item.name === 'control_after_generate') : null;
            if (control?.value !== 'fixed') continue;
            held.push({ widget, control, seed: widget.value });
            control.value = 'increment';
        }
    }
    return () => held.forEach(({ widget, control, seed }) => {
        control.value = 'fixed';
        widget.value = seed;
    });
}

const BUSY = 'ComfyUI is submitting another batch. Wait for submission to finish, then try again.';
const QUEUED = 'ComfyUI was submitting another batch: this run waits in its queue and will go after it, with no receipt. Check the ComfyUI queue before retrying.';
const LATE = 'The ComfyUI frontend did not send this run: it answered that another batch was being submitted or that it stopped (sign-in, workspace). Check the ComfyUI queue before retrying.';
const busy = app => Boolean(app.processingQueue || app.queueSubmission?.processingQueue);

/**
 * Capture submission receipts from one native ComfyUI queue request, preserving its seed/widget hooks; a batch varies held seeds
 * (varySeeds) but those in `keep`; `cut` changes each of our prompts before it goes (base_only.js), the canvas staying as it is.
 * Ours is known by the request ID its promptQueueing carries: the one sent inside the call (the app-held queue and newer
 * frontends' QueueSubmission), or later the first of our size (another extension awaiting before the native queuePrompt).
 * Until then, and on a frontend announcing nothing, the first `batch` submissions after a free queue took our request are
 * ours: the native queue sends a batch's prompts before the next request it holds.
 */
export async function queueTracked(app, api, batch = 1, { cut = null, keep = [] } = {}) {
    if (busy(app)) throw new Error(BUSY);
    if (typeof app.queuePrompt !== 'function' || typeof api.queuePrompt !== 'function') {
        throw new Error('This ComfyUI frontend cannot queue prompts from AI. Update the frontend before running from AI.');
    }
    // The host counter, where shown, only bounds ours from below: an extension awaiting first lets a request filed meanwhile take it.
    const floor = Number.isSafeInteger(app.nextQueueRequestId) ? app.nextQueueRequestId : null;
    let requestId = null;
    const original = api.queuePrompt;
    const ids = [];
    let capturing = false, waiting = true, inCall = false, error = '', refused = null, attempts = 0;
    let complete, verdict;
    const ownDone = new Promise(resolve => { complete = resolve; });
    // A busy native queue only files the request and answers false at once (its own batch goes on): known a tick after the call.
    const free = new Promise(resolve => { verdict = resolve; });
    const queued = () => { capturing = false; error ||= QUEUED; complete(); };
    const started = event => {
        const id = event.detail?.requestId;
        // Announced inside our call it is ours; later, the first one of our size not older than the counter.
        const size = inCall || (event.detail?.batchCount ?? batch) === batch;
        if (requestId === null && waiting && attempts === 0 && id != null && size && !(floor !== null && id < floor)) requestId = id;
        if (requestId === null && id != null && attempts === 0) capturing = false; // another request first: its prompts come before ours
        if (requestId === null || id !== requestId) return;
        // Sent before the native queue looks whether it is busy: a visible busy flag now means ours waits behind another batch.
        if (busy(app)) queued();
        else capturing = true;
    };
    const finished = event => { if (requestId !== null && event.detail?.requestId === requestId) { capturing = false; complete(); } };
    const wrapped = async function (...args) {
        if (capturing) await free; // until then a call may be the other batch's, not ours
        // Calls queued by the user behind this batch run after its promptQueued event (or its last prompt, unannounced).
        const ours = capturing && attempts < batch;
        if (ours) attempts++;
        try {
            if (ours && cut) args[1] = { ...args[1], output: cut(args[1].output) };
            const result = await original.apply(this, args);
            if (ours) {
                if (typeof result?.prompt_id === 'string' && result.prompt_id) ids.push(result.prompt_id);
                else { error = 'ComfyUI did not return a prompt ID for this submission.'; capturing = false; complete(); }
                // No promptQueued will name an unannounced request: end after its last prompt, once the native afterQueued hooks ran.
                if (requestId === null && ids.length === batch) { capturing = false; setTimeout(complete, 0); }
            }
            return result;
        } catch (failure) {
            if (ours) { error = reason(failure); refused = refusal(failure); capturing = false; complete(); }
            throw failure; // the native error display and partial-batch handling still run
        }
    };
    api.addEventListener('promptQueueing', started);
    api.addEventListener('promptQueued', finished);
    api.queuePrompt = wrapped;
    const unvary = batch > 1 ? varySeeds(app.graph, keep) : null;
    try {
        // Native queuePrompt may also drain later manual requests. Return our receipt as soon as
        // our batch ends, but still handle a later rejection from the native queue promise.
        capturing = true; // not announced yet: the next submissions are ours, once the queue proves free
        inCall = true;
        let native;
        try { native = Promise.resolve(app.queuePrompt(0, batch)); } finally { inCall = false; }
        // Already settled with false means a busy queue: that reply's turn comes before this check's.
        let early = true;
        native.then(answer => { if (answer === false && early) { verdict(false); queued(); } }, () => {});
        Promise.resolve().then(() => { early = false; verdict(true); });
        const nativeDone = native.then(answer => {
            if (answer === false && !ids.length) error ||= LATE; // answered false later: a busy queue behind another extension's await, or it stopped
        }, failure => {
            if (ids.length < batch) { error ||= reason(failure); refused ||= refusal(failure); }
        });
        await Promise.race([nativeDone, ownDone]);
    } catch (failure) {
        error ||= reason(failure);
    } finally {
        waiting = false;
        capturing = false;
        unvary?.();
        if (api.queuePrompt === wrapped) api.queuePrompt = original;
        api.removeEventListener('promptQueueing', started);
        api.removeEventListener('promptQueued', finished);
    }
    if (!ids.length && !attempts && !error) error = 'ComfyUI finished without sending this run (no prompt reached the server). Check ComfyUI before retrying.';
    if (ids.length < batch) error ||= `Only ${ids.length} of ${batch} prompts were accepted. Check ComfyUI before retrying.`;
    return { prompt_ids: [...ids], queued: ids.length, requested: batch, ...(error ? { submission_error: error } : {}), ...(refused ? { refusal: refused } : {}) };
}
