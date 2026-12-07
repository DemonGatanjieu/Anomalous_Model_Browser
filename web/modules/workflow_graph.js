/**
 * A saved workflow with its subgraphs opened up: every node inside a subgraph (ComfyUI's
 * definitions.subgraphs, nested ones too) laid into one flat graph next to the outer nodes, wired
 * through the subgraph's inputs and outputs as if the subgraph box were not there. Inner nodes get
 * the id "outer:inner" (the outer id first, so they never clash with outer ones), `root` (the id of
 * the outer box they sit in) and `place` (the subgraph names, outside in). A value the outer box
 * holds for one of the subgraph's widget inputs reaches the inner node as a Primitive node of its
 * own, the way a linked value is read anywhere else; where the box's values do not line up with the
 * subgraph's inputs, none is taken and the inner nodes keep their own. A box whose subgraph is not
 * in the file stays a plain node. A bypassed or muted box turns its inner nodes off too.
 * Read by recipe_flow.js before it reads stages, so a subgraph's samplers and models are found.
 */

const DEPTH = 4; // subgraphs in subgraphs deeper than this stay closed
const WIDGET_TYPES = new Set(['INT', 'FLOAT', 'STRING', 'BOOLEAN', 'COMBO']);
const IN = -10;
const OUT = -20;

const linkOf = link => (Array.isArray(link)
    ? { id: link[0], origin: link[1], slot: link[2], target: link[3], targetSlot: link[4], type: link[5] }
    : { id: link.id, origin: link.origin_id, slot: link.origin_slot, target: link.target_id, targetSlot: link.target_slot, type: link.type });

/** Whether `workflow` has subgraph boxes to open. */
export function hasSubgraphs(workflow) {
    const ids = new Set((workflow?.definitions?.subgraphs || []).map(item => item?.id));
    return Boolean(ids.size) && (workflow.nodes || []).some(node => ids.has(node?.type));
}

/** `workflow` with its subgraphs opened up ({ nodes, links }, links as arrays); the workflow itself when it has none. */
export function flattenWorkflow(workflow) {
    if (!hasSubgraphs(workflow)) return workflow;
    const definitions = new Map(workflow.definitions.subgraphs.map(item => [item.id, item]));
    const nodes = [];
    const links = [];
    let next = 0;
    const wire = (from, to, toSlot, type) => {
        next += 1;
        const id = `f${next}`;
        links.push([id, from[0], from[1], to, toSlot, type]);
        return id;
    };

    /**
     * Lays one level's nodes. `level`: { nodes, links }; `prefix` before its ids; `bound(slot)` where the
     * subgraph's input `slot` comes from ([key, slot] or null); returns where its outputs come from by slot.
     */
    function lay(level, prefix, bound, context) {
        const levelLinks = new Map((level.links || []).filter(Boolean).map(link => [String(linkOf(link).id), linkOf(link)]));
        const boxes = new Map();
        const opened = new Map();
        for (const node of level.nodes || []) {
            if (definitions.has(node?.type) && context.depth < DEPTH && !context.open.has(node.type)) boxes.set(String(node.id), node);
        }
        /** Where `origin`'s output `slot` really comes from: [key, slot] or null. */
        const source = (origin, slot) => {
            if (origin === IN) return bound(slot);
            const box = boxes.get(String(origin));
            if (!box) return [`${prefix}${origin}`, slot];
            return open(box)?.[slot] ?? null;
        };
        function open(box) {
            const key = String(box.id);
            if (opened.has(key)) return opened.get(key);
            opened.set(key, null); // a box fed by its own output: no source
            const definition = definitions.get(box.type);
            const names = (definition.inputs || []).map(input => input?.name);
            const fed = new Map();
            for (const [at, port] of (box.inputs || []).entries()) {
                const link = port?.link == null ? null : levelLinks.get(String(port.link));
                if (link && link.targetSlot === at) fed.set(port.name, source(link.origin, link.slot));
            }
            // the box's own values, one per widget input of the subgraph, in order (when they line up)
            const widgetInputs = (definition.inputs || []).filter(input => WIDGET_TYPES.has(input?.type));
            const values = Array.isArray(box.widgets_values) && box.widgets_values.length === widgetInputs.length ? box.widgets_values : null;
            const held = new Map();
            const boundInner = (slot) => {
                const name = names[slot];
                if (fed.has(name)) return fed.get(name);
                const at = values ? widgetInputs.findIndex(input => input.name === name) : -1;
                if (at < 0) return null;
                if (!held.has(name)) {
                    const id = `${prefix}${key}:in${slot}`;
                    nodes.push({ id, type: 'PrimitiveNode', title: name, mode: 0, inputs: [], outputs: [], widgets_values: [values[at]], root: context.root ?? key, place: [...context.place, definition.name || ''], held: true });
                    held.set(name, [id, 0]);
                }
                return held.get(name);
            };
            const outputs = lay(definition, `${prefix}${key}:`, boundInner, {
                depth: context.depth + 1, root: context.root ?? key, place: [...context.place, definition.name || ''],
                off: context.off || box.mode === 2 || box.mode === 4 ? (context.off || box.mode) : 0,
                open: new Set([...context.open, box.type]),
            });
            opened.set(key, outputs);
            return outputs;
        }
        for (const node of level.nodes || []) {
            if (!node || boxes.has(String(node.id))) continue;
            const key = `${prefix}${node.id}`;
            const inputs = (node.inputs || []).map((port, at) => {
                const link = port?.link == null ? null : levelLinks.get(String(port.link));
                const from = link ? source(link.origin, link.slot) : null;
                return { ...port, link: from ? wire(from, key, at, link.type ?? port.type) : null };
            });
            nodes.push({
                ...node, id: key, inputs,
                ...(context.off ? { mode: context.off } : {}),
                ...(context.root == null ? {} : { root: context.root, place: context.place }),
            });
        }
        for (const box of boxes.values()) open(box);
        const outputs = [];
        for (const link of levelLinks.values()) {
            if (link.target === OUT) outputs[link.targetSlot] = source(link.origin, link.slot);
        }
        return outputs;
    }

    lay(workflow, '', () => null, { depth: 0, root: null, place: [], off: 0, open: new Set() });
    return { ...workflow, nodes, links, definitions: undefined };
}
