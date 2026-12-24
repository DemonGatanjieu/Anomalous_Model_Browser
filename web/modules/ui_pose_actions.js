/**
 * The pose library's one button and what it does on the canvas as it is now (pose_use.js decides): put the pose
 * into the pose picture already in use, auto-wire it with the chosen control model, or place a control group or
 * the picture alone just right of the workflow. A card dropped on the canvas places its picture (pose_drop.js).
 */
import { app } from '../../../scripts/app.js';
import { translate } from './locales.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { beginPoseWiring, poseDestination, putPoseImage, putPoseModule } from './mcp_canvas_edit.js';
import { placeImage } from './pose_drop.js';
import { moduleCount, rememberModule } from './pose_module.js';
import { besideWorkflow, poseToSwap, rememberPicture, usePlan } from './pose_use.js';
import { draftUse } from './ui_draft_use.js';
import { poseModuleControl } from './ui_pose_module.js';
import { canvasTarget, familyLabel, placePoseBlock, poseBlock, poseModule, renderPose, selectedIds } from './pose_library.js';

/** Something over the library takes Esc first: a menu, the size panel, a drag, or a window opened over `root`'s. */
export function escapeTakenAbove(root) {
    if (document.querySelector('.anomalous-action-menu, .anomalous-pose-module-menu, .anomalous-pose-size-panel, .anomalous-material-drag-hint, #anomalous-container[data-page="poses"].is-rail-peek')) return true;
    const top = [...document.querySelectorAll('.anomalous-ai-connect-overlay, .anomalous-dialog-overlay')].at(-1);
    return Boolean(top && !top.contains(root));
}

/** Plain words for a refused or failed pose: the server's reason code, else its status. */
export function problemText(error, t = translate) {
    const family = familyLabel(error.family);
    if (['poseWrongTarget', 'poseStale', 'poseModuleInvalid'].some(key => t(key) === error.message)) return error.message;
    if (error.reason === 'module_missing') return t('poseModuleMissing');
    if (error.reason === 'module_family') return t('poseUseOtherFamily', { family });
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

const graph = () => app.canvas?.graph || app.graph;

/** Bring what was just placed into view, picked, so it is easy to find and to wire. */
function reveal(ids) {
    const g = graph();
    const nodes = ids.map(id => g?.getNodeById?.(id)).filter(Boolean);
    if (!nodes.length) return;
    app.canvas.selectNodes?.(nodes);
    app.canvas.centerOnNode?.(nodes[0]);
}

/**
 * `params()`: what to render for the chosen pose (null while none). `title()`: its name. `onState(state)` after
 * every check; `say(text, tone)` for a failure. `root` goes inert while an action runs; `finish()` after one.
 * `kind()`: "pose", "depth" or "draft", what the library shows now; `t`: its words. A draft takes no control model: how the
 * canvas takes it is ui_draft_use.js's.
 */
export function poseCanvasActions({ scope, root, finish, params, title, onState, say, showLack, kind = () => 'pose', t = translate }) {
    let busy = false, plan = 'loading', swap = null, target = {}, wireProblem = '', checked = '', generation = 0;
    const problem = error => problemText(error, t);
    const control = poseModuleControl({ scope, active: () => !scope.signal.aborted, showLack, problemText: problem, onChange: () => void refresh(), kind, t });

    const drafts = draftUse({ scope, t, onChange: () => void refresh() });
    const chip = control.chip();
    let way = null; // how the canvas takes the chosen draft

    const state = () => ({ plan, swap, target, wireProblem, busy, way, draft: kind() === 'draft', control: control.state() });

    async function run(action) {
        if (busy) return;
        busy = true;
        root.inert = true;
        say('');
        onState(state());
        try { await action(); }
        catch (error) {
            if (scope.signal.aborted) return;
            say(problem(error), 'bad');
            if (error.reason === 'module_missing') void control.refresh(true);
            if (error.reason === 'missing_model') showLack(familyLabel(error.family));
        } finally {
            busy = false;
            root.inert = false;
            checked = '';
            void refresh();
        }
    }

    /** Card `name` dropped on the canvas: a new Load Image there, or the picture of the Load Image it fell on. */
    function place(wanted, node = null, position = null, name = title()) {
        return run(async () => {
            const answer = await placeImage(wanted, node, position, scope.signal);
            if (scope.signal.aborted) return;
            rememberPicture(answer.image, name);
            showWorkbenchToast(t(answer.unchanged ? 'poseUnchanged' : node ? 'poseReplaced' : 'poseInserted'));
            finish();
        });
    }

    /** Look at the canvas again. A wire is asked of the server first, so the bar never promises one it refuses. */
    async function refresh() {
        if (scope.signal.aborted || busy) return;
        const draft = kind() === 'draft';
        chip.hidden = draft;
        if (draft) return void refreshDraft();
        drafts.root.hidden = true;
        way = null;
        void control.refresh();
        swap = poseToSwap(graph(), selectedIds(), kind());
        control.swapping(Boolean(swap));
        target = canvasTarget();
        const now = control.state(), wanted = params();
        const could = !swap && now.mode === 'module' && !target.problem && now.choice.family === now.family;
        const key = JSON.stringify([target.loader, target.model, now.choice?.key, wanted?.id]);
        const current = ++generation;
        if (could && wanted && key !== checked) {
            plan = 'loading';
            onState(state());
            try {
                const answer = await poseBlock({ id: wanted.id, loader: target.loader, main_base: target.model, key: now.choice.key, check: true });
                if (current !== generation || scope.signal.aborted) return;
                const installed = !answer.reason && Object.values(answer.nodes).every(spec => globalThis.LiteGraph?.registered_node_types?.[spec.class_type]);
                wireProblem = answer.reason ? problem({ ...answer, message: answer.error }) : installed ? '' : t('poseNeedsPack');
            } catch (error) {
                if (current !== generation || scope.signal.aborted) return;
                wireProblem = problem(error);
            }
            checked = key;
        } else if (!could) wireProblem = '';
        if (current !== generation) return;
        plan = usePlan({ swap, target, control: control.state(), wireProblem });
        onState(state());
    }

    async function refreshDraft() {
        const current = ++generation;
        try {
            const found = await drafts.look(params()?.id);
            if (!found || current !== generation || scope.signal.aborted) return;
            ({ plan, swap, target, use: way } = found);
            wireProblem = '';
        } catch (error) {
            if (current !== generation || scope.signal.aborted) return;
            plan = 'image';
            swap = way = null;
            wireProblem = problem(error);
        }
        onState(state());
    }

    /** The one button. */
    function go() {
        if (busy || plan === 'loading') return;
        const now = control.state();
        if (kind() !== 'draft' && plan !== 'swap' && now.mode === 'missing') return control.open();
        const wanted = params();
        if (!wanted) return;
        const name = title();
        if (plan === 'swap') return run(async () => {
            const { node } = swap;
            const destination = poseDestination(node, scope.signal);
            const picture = kind() === 'draft' ? await drafts.instead(wanted.id, swap.picture) : await renderPose(wanted);
            const answer = await putPoseImage(picture.image, node, null, destination);
            rememberPicture(picture.image, name);
            showWorkbenchToast(answer.unchanged ? t('poseUnchanged') : t('poseUseSwapped', { name }));
            finish();
        });
        if (plan === 'wire' && kind() === 'draft') return run(async () => {
            const block = await drafts.place(wanted.id);
            if (!block) return;
            rememberPicture(block.image, name);
            showWorkbenchToast(t('posePlaced', { name }));
            finish();
        });
        if (plan === 'wire') return run(async () => {
            const { model, loader, ticket } = beginPoseWiring(null, scope.signal);
            const block = await poseBlock({ ...wanted, main_base: model, loader, key: now.choice.key });
            if (scope.signal.aborted) return;
            await placePoseBlock(block.nodes, block.roles, { ticket, model, family: block.family, kind: kind() });
            rememberPicture(block.image, name);
            rememberModule(now.choice, now.family, undefined, kind());
            showWorkbenchToast(t('posePlaced', { name }));
            finish();
        });
        if (plan === 'module') return run(async () => {
            const destination = poseDestination(null, scope.signal);
            const group = await poseModule({ ...wanted, key: now.choice.key });
            putPoseModule(group.nodes, now.choice, besideWorkflow(destination()), destination, kind());
            rememberPicture(group.image, name);
            rememberModule(now.choice, now.family, undefined, kind());
            reveal([...selectedIds()]);
            showWorkbenchToast(t('poseUseModulePlaced', { n: moduleCount(now.choice.kind) }));
            finish();
        });
        return run(async () => {
            const destination = poseDestination(null, scope.signal);
            const picture = await renderPose(wanted);
            const answer = await putPoseImage(picture.image, null, besideWorkflow(destination()), destination);
            rememberPicture(picture.image, name);
            reveal([answer.node_id]);
            showWorkbenchToast(t('poseUseImagePlaced'));
            finish();
        });
    }

    /** The chosen pose with the chosen control model, made as the group the button places and handed to
     * `save(nodes, choice, name)`, which keeps it as one of the user's combos. */
    function keep(save) {
        const now = control.state(), wanted = params();
        if (busy || !wanted || now.mode !== 'module') return;
        const name = [title(), now.short].filter(Boolean).join(' · ');
        return run(async () => {
            const group = await poseModule({ ...wanted, key: now.choice.key });
            if (scope.signal.aborted) return;
            rememberPicture(group.image, title());
            await save(group.nodes, now.choice, name);
        });
    }

    return {
        run, place, go, refresh, state, keep, canKeep: () => kind() !== 'draft' && control.state().mode === 'module',
        chip, ways: drafts.root, openControl: control.open,
        get busy() { return busy; },
    };
}
