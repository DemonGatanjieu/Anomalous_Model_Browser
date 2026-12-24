/**
 * The control library's button on its drafts tab: how the canvas takes the chosen draft (as the base the sampler paints over,
 * or as the picture MOSS looks at), what the button says of it, and putting it there. api/draft_routes.py knows which ways the
 * canvas's model has and builds the group; it lands through mcp_canvas_edit.js as one Ctrl+Z step. A canvas without one plain
 * sampler gets the picture alone.
 */
import { app } from '../../../scripts/app.js';
import { findRoles, latentSize, positiveWords } from './canvas_roles.js';
import { modelLineStart } from './graph_splice.js';
import { draftBlock, placePoseBlock, selectedIds } from './pose_library.js';
import { poseToSwap } from './pose_use.js';
import { findModelComboWidget } from './ui_node_model_picker.js';

const graph = () => app.canvas?.graph || app.graph;

/** The sampler a draft goes to with its model, prompt and size, or why there is none: {near, model, words, width, height} or {problem}. */
export function draftTarget(g = graph()) {
    try {
        const picked = [...selectedIds()].map(id => g.getNodeById(Number(id))).find(node => node?.inputs?.some(input => input.name === 'latent_image'));
        const { sampler, decode } = findRoles(g, picked?.id ?? null);
        if (!decode) return { problem: 'structure' };
        return { near: sampler.id, model: findModelComboWidget(modelLineStart(g, sampler))?.value || '',
            words: positiveWords(g, sampler), ...latentSize(g, sampler) };
    } catch {
        return { problem: (g?._nodes || []).some(node => /sampler/i.test(node.type)) ? 'several' : 'no_sampler' };
    }
}

/** `t`: the words of the drafts tab; `onChange()`: another way chosen. */
export function draftUse({ scope, t, onChange }) {
    const root = document.createElement('div');
    root.className = 'anomalous-draft-use';
    root.setAttribute('role', 'radiogroup');
    root.setAttribute('aria-label', t('draftUseLabel'));
    root.hidden = true;
    let ways = [], use = null, wish = null, asked = '';

    function draw() {
        root.replaceChildren(...(ways.length > 1 ? ways : []).map(way => {
            const choice = document.createElement('button');
            choice.type = 'button';
            choice.className = 'anomalous-draft-way';
            choice.setAttribute('role', 'radio');
            choice.setAttribute('aria-checked', String(way === use));
            choice.textContent = t('draftUse_' + way);
            choice.title = t('draftUseTip_' + way);
            choice.onclick = () => {
                use = wish = way;
                draw();
                onChange();
            };
            return choice;
        }));
        root.hidden = ways.length < 2;
    }

    /** What the button would do for draft `id` now: {plan, swap, target, use, problem}. */
    async function look(id) {
        const g = graph(), target = draftTarget(g);
        const key = JSON.stringify([id, target.model, target.problem]);
        if (id && !target.problem && key !== asked) {
            const answer = await draftBlock({ id, model: target.model, check: true });
            if (scope.signal.aborted) return null;
            ways = answer.uses;
            use = ways.includes(wish) ? wish : answer.use;
            asked = key;
        } else if (target.problem) {
            ways = [];
            asked = '';
        }
        draw();
        // The draft on the canvas is a base already: only its picture changes. As a reference its words change with it.
        const swap = use === 'base' || target.problem ? baseInUse(g) : null;
        return { swap, target, use, plan: swap ? 'swap' : target.problem || !use ? 'image' : 'wire' };
    }

    function baseInUse(g) {
        const found = poseToSwap(g, selectedIds(), 'draft');
        const feeds = (found?.node.outputs || []).flatMap(output => output.links || [])
            .map(link => (g.links?.get?.(link) || g.links?.[link])?.target_id).map(id => g.getNodeById(id));
        return feeds.some(node => /VAEEncode/i.test(node?.type || '')) ? found : null;
    }

    /** Draft `id` for the place of `picture`, a draft in use as a base: in its own shape, with as many pixels, as the
     * canvas's picture takes its size from it. */
    async function instead(id, picture) {
        const old = new Image();
        old.src = '/view?' + new URLSearchParams({ filename: picture, type: 'input' });
        const known = await old.decode().then(() => true, () => false);
        return draftBlock({ id, use: 'base', ...(known ? { canvas_width: old.naturalWidth, canvas_height: old.naturalHeight } : {}) });
    }

    async function place(id) {
        const target = draftTarget();
        const block = await draftBlock({ id, use, model: target.model, words: target.words, canvas_width: target.width, canvas_height: target.height });
        if (scope.signal.aborted) return null;
        await placePoseBlock(block.nodes, block.roles, undefined, target.near);
        return block;
    }

    return { root, look, place, instead };
}
