// The node types a workflow lacks here: told once each, inside subgraphs and group nodes too, and never the types those make themselves.
import assert from 'node:assert/strict';
import { missingNodeTypes } from '../web/modules/missing_nodes.js';

const registry = { KSampler: {}, Note: {} };
const node = type => ({ type });

assert.deepEqual(missingNodeTypes({ nodes: [node('KSampler'), node('Note')] }, registry), [], 'all here');
assert.deepEqual(missingNodeTypes({ nodes: [node('ColorMatch'), node('KSampler'), node('ColorMatch')] }, registry), ['ColorMatch'], 'once each');
assert.deepEqual(missingNodeTypes({
    nodes: [node('0c1d-uuid'), node('workflow>upscale')],
    definitions: { subgraphs: [{ id: '0c1d-uuid', nodes: [node('KSampler'), node('InsideOne')] }] },
    extra: { groupNodes: { upscale: { nodes: [node('GroupedOne')] } } },
}, registry), ['InsideOne', 'GroupedOne'], 'a subgraph and a group node are no missing types, what they hold may be');
assert.deepEqual(missingNodeTypes({ nodes: [node('ColorMatch')] }, undefined), [], 'nothing to ask yet: nothing claimed');
assert.deepEqual(missingNodeTypes(undefined, registry), []);
console.log('missing_nodes: ok');
