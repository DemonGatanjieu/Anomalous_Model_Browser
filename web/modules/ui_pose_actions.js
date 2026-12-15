/**
 * Putting the shown pose on the canvas, from the preview or the editor: "Place on canvas" (drag it, or click
 * and the skeleton follows the pointer), auto-wiring under the full canvas check, and plain words for a refusal.
 */
import { poseModuleControl } from './ui_pose_module.js';
import { beginPoseWiring } from './mcp_canvas_edit.js';
import { bindPoseDrag, followPose, placeImage } from './pose_drop.js';
import { translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { canvasTarget, familyLabel, placePoseBlock, poseBlock } from './pose_library.js';

/**
 * Something over the library takes Esc first: a menu, the size panel, a skeleton following the pointer,
 * a drag, or a window opened over the one `root` is in.
 */
export function escapeTakenAbove(root) {
    if (document.querySelector('.anomalous-action-menu, .anomalous-pose-module-menu, .anomalous-pose-size-panel, .anomalous-pose-follow, .anomalous-material-drag-hint')) return true;
    const top = [...document.querySelectorAll('.anomalous-ai-connect-overlay, .anomalous-dialog-overlay')].at(-1);
    return Boolean(top && !top.contains(root));
}

/** Plain words for a refused or failed pose: the server's reason code, else its status. */
export function problemText(error) {
    const family = familyLabel(error.family);
    if (['poseWrongTarget', 'poseStale'].some(key => t(key) === error.message)) return error.message;
    if (error.reason === 'module_missing') return t('poseModuleMissing');
    if (['poseModuleBlank','poseModuleInvalid'].some(key => t(key) === error.message)) return error.message;
    if (error.reason === 'unknown_base') return t('poseNoBase');
    if (error.reason === 'missing_model') return t('poseNoModel', { family });
    if (error.reason === 'blocked') {
        if (/not installed/i.test(error.message)) return t('poseNeedsPack');
        if (/SetUnionControlNetType/.test(error.message)) return t('poseUpdateComfy');
        if (/turned block/i.test(error.message)) return t('poseTurnedOff');
        return t('poseBlocked');
    }
    if (error.status === 403) return /sandbox/i.test(`${error.reason} ${error.message}`) ? t('poseSandbox') : t('poseLocalOnly');
    if (error.status === 404) return t('poseGone');
    if (error.status === 409 && !error.reason) return t('poseConflict');
    return t('poseFailed', { error: error.message });
}

/**
 * `params()`: what to render for the shown pose (null while none). `say(text, tone)`: the status line of the
 * view in front. `root` goes inert while an action runs; `finish()` after a placement.
 */
export function poseCanvasActions({ owner, scope, root, finish, params, title, say, showLack }) {
    let busy = false, checked = '', generation = 0, problem = t('poseChecking');
    const wires = new Set();
    const modules = poseModuleControl({owner, scope, params, showLack, problemText, run, finish});

    async function run(action) {
        if (busy) return;
        busy = true;
        root.inert = true;
        say('');
        try { await action(); }
        catch (error) {
            if (scope.signal.aborted) return;
            say(problemText(error), 'bad');
            if (error.reason === 'missing_model') showLack(familyLabel(error.family));
        } finally {
            busy = false;
            root.inert = false;
            void refresh();
        }
    }

    function place(wanted, node = null, position = null, destination) {
        return run(async () => {
            const answer = await placeImage(wanted, node, position, scope.signal, destination);
            if (scope.signal.aborted) return;
            showWorkbenchToast(t(answer.unchanged ? 'poseUnchanged' : node ? 'poseReplaced' : 'poseInserted'));
            finish();
        });
    }

    /**
     * The primary button. A drag drops it; a click lets the skeleton of `stage()` follow the pointer. What lands is
     * the Control chip's choice: the pose image (new, or into a LoadImage), or a control group on empty canvas.
     */
    function insertButton(stage) {
        const node = document.createElement('button');
        node.type = 'button';
        node.className = 'anomalous-pose-primary anomalous-pose-insert';
        node.append(icon('image', 16), Object.assign(document.createElement('span'), { textContent: t('poseInsert') }));
        node.title = t('poseDropHint');
        node.onclick = event => {
            if (busy) return;
            const now = modules.mode();
            if (now === 'missing') return modules.open();
            if (now === 'module') return modules.follow(event, stage());
            const wanted = now === 'image' && params();
            if (wanted) followPose(event, stage(), owner, scope, (position, destination) => place(wanted, null, position, destination));
        };
        const source = () => {
            const now = !busy && modules.mode();
            return now === 'module' ? modules.payload() : now === 'image' ? params() : null;
        };
        bindPoseDrag(node, owner, scope, source,
            (data, ...rest) => data?.row ? modules.place(data, ...rest) : place(data, ...rest), () => modules.mode() === 'module');
        return node;
    }

    function paint() {
        // One for the preview and one for the editor, both for the life of the window.
        for (const entry of wires) {
            entry.button.disabled = Boolean(problem);
            entry.button.title = problem || t('poseApplyHint');
            entry.reason.textContent = problem;
            entry.reason.hidden = !problem;
        }
    }

    /** "Auto-wire" and the one quiet line that says why it cannot, while it cannot. */
    function wireControl() {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'anomalous-pose-quiet anomalous-pose-wire';
        button.append(icon('plug', 15), Object.assign(document.createElement('span'), { textContent: t('poseApply') }));
        button.onclick = () => run(applyToCanvas);
        const reason = document.createElement('p');
        reason.className = 'anomalous-pose-wire-reason';
        reason.setAttribute('role', 'status');
        const entry = { button, reason };
        wires.add(entry);
        paint();
        return entry;
    }

    function availability(message = '') {
        problem = message;
        paint();
    }

    /** Check again when the canvas changed; the answer does not depend on which pose is shown. */
    async function refresh() {
        const wanted = params();
        if (scope.signal.aborted || !wanted || busy) return;
        void modules.refresh();
        const here = canvasTarget();
        const key = JSON.stringify([here.problem, here.loader, here.model]);
        if (checked === key) return;
        checked = key;
        const current = ++generation;
        if (here.problem) return availability(t('poseCanvas_' + here.problem));
        availability(t('poseChecking'));
        try {
            const answer = await poseBlock({ id: wanted.id, loader: here.loader, main_base: here.model, check: true });
            if (current !== generation || scope.signal.aborted) return;
            if (answer.reason) return availability(problemText({ ...answer, message: answer.error }));
            const installed = Object.values(answer.nodes).every(spec => globalThis.LiteGraph?.registered_node_types?.[spec.class_type]);
            availability(installed ? '' : t('poseNeedsPack'));
        } catch (error) {
            if (current === generation && !scope.signal.aborted) availability(problemText(error));
        }
    }

    async function applyToCanvas() {
        const here = canvasTarget();
        if (here.problem) return availability(t('poseCanvas_' + here.problem));
        const { model, loader, ticket } = beginPoseWiring(null, scope.signal);
        checked = '';
        say(t('poseApplying'));
        const block = await poseBlock({ ...params(), main_base: model, loader });
        if (scope.signal.aborted) return;
        await placePoseBlock(block.nodes, block.roles, { ticket, model, family: block.family });
        showWorkbenchToast(t('posePlaced', { name: title() }));
        finish();
    }

    return { run, place, insertButton, controlChip:modules.chip, wireControl, refresh, get busy() { return busy; } };
}
