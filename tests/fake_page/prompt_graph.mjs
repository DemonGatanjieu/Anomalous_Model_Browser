// A small canvas for the tests of prompt boxes: the types of its nodes, `app` with one graph open, what is picked on it.
// After installPage (dom.mjs), before any module of the plugin.
globalThis.Node = document.createElement('div').constructor;
globalThis.Option = function Option(label, value) {
    return Object.assign(document.createElement('option'), { textContent: label, value });
};
const long = ['STRING', { multiline: true }];
const type = required => ({ nodeData: { input: { required } } });
globalThis.LiteGraph = { registered_node_types: {
    CLIPTextEncode: type({ text: long, clip: ['CLIP'] }), KSampler: type({ positive: ['CONDITIONING'] }),
    PrimitiveStringMultiline: type({ value: long }), CaseConverter: type({ string: long, mode: [['UPPER']] }),
    StringConcatenate: type({ string_a: long, string_b: long }), Loader: type({ positive: long, negative: long }),
} };

const selected = {};
export const app = { canvas: { selected_nodes: selected, setDirty() {}, centerOnNode() {}, selectNode(node) { pick(node); } } };
globalThis.__loadOrderStand = new Proxy(app, { get: (target, key) => (key in target ? target[key] : key === 'then' ? undefined : () => undefined) });
export const pick = (node) => { for (const key of Object.keys(selected)) delete selected[key]; if (node) selected[node.id] = node; };

/** An empty graph, open on the canvas: { add, link, text, encode, sampler }. */
export function open() {
    const nodes = [];
    const links = new Map();
    const graph = { _nodes: nodes, getLink: id => links.get(id), getNodeById: id => nodes.find(node => node.id === id) || null,
        beforeChange() {}, afterChange() {}, change() {}, setDirtyCanvas() {} };
    app.graph = graph;
    app.canvas.graph = graph;
    const add = (id, kind, inputs, output, values = {}, mode = 0) => {
        // As ComfyUI has it: each box has an input of its name too, to link it.
        const node = { id, type: kind, graph, mode, outputs: [{ type: output, links: [] }],
            inputs: [...inputs.map(name => ({ name, type: name === 'text' ? 'STRING' : '*', link: null })),
                ...Object.keys(values).map(name => ({ name, type: 'STRING', widget: { name }, link: null }))],
            widgets: Object.entries(values).map(([name, value]) => ({ name, value })) };
        nodes.push(node);
        return node;
    };
    const link = (from, to, name) => {
        const id = links.size + 1;
        const slot = to.inputs.findIndex(input => input.name === name);
        links.set(id, { id, origin_id: from?.id ?? -10, origin_slot: 0, target_id: to.id, target_slot: slot });
        to.inputs[slot].link = id;
        from?.outputs[0].links.push(id);
    };
    const text = (id, value, mode) => add(id, 'PrimitiveStringMultiline', [], 'STRING', { value }, mode);
    const encode = (id, value) => add(id, 'CLIPTextEncode', ['clip'], 'CONDITIONING', { text: value });
    const sampler = id => add(id, 'KSampler', ['model', 'positive', 'negative'], 'LATENT');
    return { add, link, text, encode, sampler, nodes };
}
