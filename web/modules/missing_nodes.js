/**
 * The node types a workflow uses that this ComfyUI does not have (no DOM). Nodes inside subgraphs and old
 * group nodes count too; the types those two make themselves are known only once the workflow is loaded,
 * so they are no missing ones. Used by the workflow page's status and Model Check.
 */

/** Each missing type once, in the workflow's order; [] while ComfyUI's own list is not there to ask. */
export function missingNodeTypes(workflow, registry = globalThis.LiteGraph?.registered_node_types) {
    if (!registry) return [];
    const subgraphs = workflow?.definitions?.subgraphs || [];
    const groups = Object.entries(workflow?.extra?.groupNodes || {});
    const made = new Set([...subgraphs.map(part => part.id), ...groups.flatMap(([name]) => [`workflow>${name}`, `workflow/${name}`])]);
    const types = [workflow, ...subgraphs, ...groups.map(([, part]) => part)]
        .flatMap(part => part?.nodes || []).map(node => node?.type || node?.class_type);
    return [...new Set(types.filter(type => type && !made.has(type) && !registry[type]))];
}
