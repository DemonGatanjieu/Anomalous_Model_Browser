/**
 * Where a LoRA loader goes into a workflow, and putting it there (Current node's "Insert LoRA"
 * and the MCP add_lora). A LoRA patches the model line (MODEL) and, when its file also trains
 * the text encoder, the CLIP line. The two lines may come from one node (a checkpoint, a full
 * LoRA loader) or from two (a UNet loader and its own CLIP loader). Every link moved keeps
 * going, now through the LoRA. Slots are found by declared type, never by index or name.
 */

const MAIN_LOADER = /checkpointloader|unetloader|unetloadergguf|diffusionmodelloader/i;
const BYPASSED = 4;

function normalizeSlotType(type) {
    return String(type ?? '').trim().toUpperCase();
}

function findSlotIndex(slots, requiredType) {
    const wanted = normalizeSlotType(requiredType);
    return Array.isArray(slots)
        ? slots.findIndex(slot => normalizeSlotType(slot?.type) === wanted)
        : -1;
}

function getGraphLink(graph, linkId) {
    if (linkId === null || linkId === undefined) return null;
    return graph?.getLink?.(linkId) || graph?.links?.[linkId] || graph?._links?.[linkId] || null;
}

function getGraphNode(graph, nodeId) {
    if (graph?.getNodeById) return graph.getNodeById(nodeId) || null;
    return Array.isArray(graph?._nodes)
        ? graph._nodes.find(node => node?.id === nodeId) || null
        : null;
}

/** The nodes an output feeds: [{ targetNode, targetSlot }]. */
function outputLinks(graph, node, slot) {
    return (node.outputs?.[slot]?.links || [])
        .map(id => getGraphLink(graph, id))
        .filter(Boolean)
        .map(link => ({ targetNode: getGraphNode(graph, link.target_id), targetSlot: link.target_slot }))
        .filter(link => link.targetNode);
}

/** The output an input is connected to: { node, slot }, or null. */
function inputSource(graph, node, slot) {
    const link = getGraphLink(graph, node.inputs?.[slot]?.link);
    const origin = link && getGraphNode(graph, link.origin_id);
    return origin ? { node: origin, slot: link.origin_slot } : null;
}

/** The LoRA loaders chained after `node` on its `type` line, in order. */
export function loraChain(graph, node, type) {
    const chain = [];
    let end = node;
    for (let hop = 0; hop < 20; hop++) {
        const slot = findSlotIndex(end.outputs, type);
        const targets = slot < 0 ? [] : outputLinks(graph, end, slot);
        if (targets.length !== 1 || !/lora/i.test(targets[0].targetNode.type || '')) break;
        end = targets[0].targetNode;
        chain.push(end);
    }
    return chain;
}

/** Follows `type` from `node` through the LoRA loaders chained after it: the last of them. */
export function chainEnd(graph, node, type) {
    return loraChain(graph, node, type).at(-1) || node;
}

/** The node the MODEL line through `node` starts at (its loader): `node` itself when it takes no MODEL. */
export function modelLineStart(graph, node) {
    let at = node;
    for (let hop = 0; hop < 20; hop++) {
        const slot = findSlotIndex(at.inputs, 'MODEL');
        const source = slot < 0 ? null : inputSource(graph, at, slot);
        if (!source) break;
        at = source.node;
    }
    return at;
}

/** The workflow's main model loaders (checkpoint, UNet), bypassed ones left out. */
export function mainModelLoaders(graph) {
    return (graph?._nodes || []).filter(node => MAIN_LOADER.test(node.type || '') && node.mode !== BYPASSED);
}

/** The canvas's one CLIP source (a loader taking no MODEL or CLIP), past its LoRAs; null unless exactly one. */
function soleClipEnd(graph) {
    const sources = (graph?._nodes || []).filter(node => node.mode !== BYPASSED && findSlotIndex(node.outputs, 'CLIP') >= 0
        && findSlotIndex(node.inputs, 'CLIP') < 0 && findSlotIndex(node.inputs, 'MODEL') < 0);
    if (sources.length !== 1) return null;
    const end = chainEnd(graph, sources[0], 'CLIP');
    return { node: end, slot: findSlotIndex(end.outputs, 'CLIP') };
}

/**
 * The CLIP that goes through a LoRA inserted before `anchor`: its own CLIP input, or, for a
 * sampler (none), the CLIP inputs of the prompt nodes wired into it when one source feeds them all.
 */
function clipBefore(graph, anchor) {
    const own = findSlotIndex(anchor.inputs, 'CLIP');
    if (own >= 0) {
        const source = inputSource(graph, anchor, own);
        return source && { ...source, links: [{ targetNode: anchor, targetSlot: own }] };
    }
    // Not its MODEL input: a LoRA already before the sampler takes a CLIP too, and it is no prompt.
    const prompts = new Set((anchor.inputs || []).map((input, index) => normalizeSlotType(input?.type) !== 'MODEL' && inputSource(graph, anchor, index)?.node)
        .filter(node => node && findSlotIndex(node.inputs, 'CLIP') >= 0));
    const links = [];
    const sources = new Map();
    for (const node of prompts) {
        const slot = findSlotIndex(node.inputs, 'CLIP');
        const source = inputSource(graph, node, slot);
        if (!source) continue;
        sources.set(`${source.node.id}:${source.slot}`, source);
        links.push({ targetNode: node, targetSlot: slot });
    }
    return sources.size === 1 ? { ...[...sources.values()][0], links } : null;
}

function unsupported(direction, code) {
    return { supported: false, direction, code, outputs: [], clip: false };
}

/**
 * Where a LoRA loader goes before or after `anchorNode`: { supported, code, direction,
 * outputs, clip }. Each of `outputs` ({ node, slot, type, links }) feeds the LoRA's input of
 * `type`, and its `links` ({ targetNode, targetSlot }) then come from the LoRA's output.
 * After: every link of the anchor's MODEL output; with `textEncoder`, also every link of its
 * CLIP output, or of the canvas's one CLIP source when it has none (a UNet loader).
 * Before: only the anchor's own MODEL input; with `textEncoder`, the CLIP from clipBefore.
 * `clip` says whether the CLIP line goes through (a full LoRA loader, else a model-only one).
 */
export function planLoraInsertion(graph, anchorNode, direction, { textEncoder = true } = {}) {
    if (!graph || !anchorNode) return unsupported(direction, 'missing_graph_or_node');
    const outputs = [];
    if (direction === 'after') {
        const slot = findSlotIndex(anchorNode.outputs, 'MODEL');
        if (slot < 0) return unsupported(direction, 'missing_chain_outputs');
        outputs.push({ node: anchorNode, slot, type: 'MODEL', links: outputLinks(graph, anchorNode, slot) });
        if (textEncoder) {
            const own = findSlotIndex(anchorNode.outputs, 'CLIP');
            const clip = own >= 0 ? { node: anchorNode, slot: own } : soleClipEnd(graph);
            if (clip) outputs.push({ ...clip, type: 'CLIP', links: outputLinks(graph, clip.node, clip.slot) });
        }
    } else if (direction === 'before') {
        const slot = findSlotIndex(anchorNode.inputs, 'MODEL');
        if (slot < 0) return unsupported(direction, 'missing_chain_inputs');
        const source = inputSource(graph, anchorNode, slot);
        if (!source) return unsupported(direction, 'unconnected_chain_inputs');
        outputs.push({ ...source, type: 'MODEL', links: [{ targetNode: anchorNode, targetSlot: slot }] });
        const clip = textEncoder ? clipBefore(graph, anchorNode) : null;
        if (clip) outputs.push({ ...clip, type: 'CLIP' });
    } else {
        return unsupported(direction, 'invalid_direction');
    }
    return { supported: true, direction, code: 'ready', outputs, clip: outputs.length > 1 };
}

/** Whether a LoRA can go before / after the node (the model line decides). */
export function loraInsertionCapabilities(graph, anchorNode) {
    return {
        before: planLoraInsertion(graph, anchorNode, 'before', { textEncoder: false }),
        after: planLoraInsertion(graph, anchorNode, 'after', { textEncoder: false }),
    };
}

function assertInsertedNodeSlots(insertedNode, types) {
    const slots = {};
    for (const type of types) {
        const input = findSlotIndex(insertedNode?.inputs, type);
        const output = findSlotIndex(insertedNode?.outputs, type);
        if (input < 0 || output < 0) {
            const error = new Error(`Inserted node does not expose ${type} input/output slots.`);
            error.code = 'inserted_node_missing_chain_slots';
            throw error;
        }
        slots[type] = { input, output };
    }
    return slots;
}

function connectOrThrow(originNode, originSlot, targetNode, targetSlot, type) {
    const link = originNode?.connect?.(originSlot, targetNode, targetSlot);
    if (!link) {
        const error = new Error(`Failed to connect ${type} while inserting the model node.`);
        error.code = 'connection_failed';
        error.channelType = type;
        throw error;
    }
}

function restoreConnections(originalConnections) {
    for (const connection of originalConnections) {
        connection.originNode?.connect?.(
            connection.originSlot,
            connection.targetNode,
            connection.targetSlot,
        );
    }
}

const NODE_SPACING = 60; // a title bar and some air between two nodes in a column
const PLACES_TRIED = [0, ...Array.from({ length: 30 }, (_, step) => [80 * (step + 1), -80 * (step + 1)]).flat()];

/** Stands `nodes` in a column before or after `anchorNode`, as near its height as there is room. */
export function placeNodes(graph, anchorNode, nodes, direction) {
    const anchorX = Number(anchorNode?.pos?.[0]) || 0;
    const anchorY = Number(anchorNode?.pos?.[1]) || 0;
    const anchorWidth = Number(anchorNode?.size?.[0]) || 220;
    const heightOf = node => Number(node?.size?.[1]) || 120;
    const width = Math.max(...nodes.map(node => Number(node?.size?.[0]) || 220));
    const height = nodes.reduce((sum, node) => sum + heightOf(node) + NODE_SPACING, -NODE_SPACING);
    const horizontalGap = 90;
    const x = direction === 'before'
        ? anchorX - width - horizontalGap
        : anchorX + anchorWidth + horizontalGap;

    const overlaps = candidateY => (graph?._nodes || []).some(node => {
        if (!node || node === anchorNode || nodes.includes(node)) return false;
        const nodeX = Number(node.pos?.[0]) || 0;
        const nodeY = Number(node.pos?.[1]) || 0;
        const nodeWidth = Number(node.size?.[0]) || 220;
        return x < nodeX + nodeWidth + 20
            && x + width + 20 > nodeX
            && candidateY < nodeY + heightOf(node) + 20
            && candidateY + height + 20 > nodeY;
    });

    let y = anchorY + (PLACES_TRIED.find(offset => !overlaps(anchorY + offset)) ?? 0);
    for (const node of nodes) {
        node.pos = [x, y];
        y += heightOf(node) + NODE_SPACING;
    }
}

const originalLinks = plan => plan.outputs.flatMap(output => output.links.map(link => ({ originNode: output.node, originSlot: output.slot, ...link })));

/**
 * Puts `insertedNode` (a LoRA loader of the plan's kind) where `plan` (planLoraInsertion) says,
 * as one graph change. All or nothing: on a failed connection the node goes and the original
 * links come back.
 */
export function spliceLora({ graph, plan, anchorNode, insertedNode, afterConnect }) {
    const slots = assertInsertedNodeSlots(insertedNode, plan.outputs.map(output => output.type));
    const original = originalLinks(plan);
    let added = false;
    graph.beforeChange?.(anchorNode);
    try {
        graph.add(insertedNode);
        added = true;
        placeNodes(graph, anchorNode, [insertedNode], plan.direction);
        for (const output of plan.outputs) {
            const { input, output: out } = slots[output.type];
            connectOrThrow(output.node, output.slot, insertedNode, input, output.type);
            for (const link of output.links) connectOrThrow(insertedNode, out, link.targetNode, link.targetSlot, output.type);
        }
        afterConnect?.();
        return insertedNode;
    } catch (error) {
        if (added) graph.remove?.(insertedNode);
        restoreConnections(original);
        throw error;
    } finally {
        graph.afterChange?.(anchorNode);
        graph.change?.();
        graph.setDirtyCanvas?.(true, true);
    }
}

/** Takes `insertedNode` out again: what `plan` moved goes back. The last one in comes out first. */
export function removeSpliced({ graph, plan, insertedNode }) {
    const original = originalLinks(plan);
    graph.remove(insertedNode);
    restoreConnections(original);
}

/** Every connected output needs one live input of its exact type to bypass it. */
export function throughLinks(graph, node) {
    const paths = [];
    for (const [out, output] of (node.outputs || []).entries()) {
        if (!output.links?.length) continue;
        const inputs = (node.inputs || []).filter(i => i.link != null && i.type === output.type);
        if (inputs.length !== 1 || output.type === '*') throw new Error(`Node ${node.id} has no unique through input for ${output.type}.`);
        const source = inputSource(graph, node, node.inputs.indexOf(inputs[0]));
        const links = outputLinks(graph, node, out);
        if (!source || links.length !== output.links.length) throw new Error(`Node ${node.id} has an unresolved wire.`);
        paths.push({ source, out, links, type: output.type });
    }
    if (!paths.length) throw new Error(`Node ${node.id} has no connected through output.`);
    return paths;
}

/** Restore only modes this operation changed. Pre-existing bypasses in the same selection stay bypassed. */
export function switchBypass(graph, nodes, bypass) {
    const changed = [];
    for (const node of nodes) {
        if (bypass && node.mode === 4) continue;
        if (!bypass && !node.properties?.amb_mcp_bypass) continue;
        if (node.mode !== (bypass ? 0 : 4)) throw new Error(`Node ${node.id} has a mode set elsewhere. Its mode was kept.`);
        if (bypass) throughLinks(graph, node);
        changed.push(node);
    }
    if (changed.length) {
        graph.beforeChange?.();
        for (const node of changed) {
            node.mode = bypass ? 4 : 0;
            if (bypass) node.properties.amb_mcp_bypass = true;
            else delete node.properties.amb_mcp_bypass;
        }
        graph.afterChange?.();
        graph.setDirtyCanvas?.(true, true);
    }
    return changed;
}

/** Put the existing LoRA's consumers back on its MODEL / CLIP sources before removing it. */
export function removeLoadedLora(graph, node) {
    const paths = throughLinks(graph, node);
    const attempted = [];
    graph.beforeChange?.(node);
    try {
        for (const { source, out, links, type } of paths) {
            for (const link of links) {
                attempted.push({ out, link, type });
                connectOrThrow(source.node, source.slot, link.targetNode, link.targetSlot, type);
            }
        }
        graph.remove(node);
    } catch (error) {
        for (const { out, link, type } of attempted.reverse()) {
            if (inputSource(graph, link.targetNode, link.targetSlot)?.node !== node) {
                connectOrThrow(node, out, link.targetNode, link.targetSlot, type);
            }
        }
        throw error;
    } finally {
        graph.afterChange?.();
    }
}
