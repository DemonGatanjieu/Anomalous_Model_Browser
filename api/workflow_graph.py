"""A saved workflow with its subgraphs opened up, as web/modules/workflow_graph.js does on the page: every
node inside a subgraph (definitions.subgraphs, nested ones too) laid into one flat graph next to the outer
nodes, wired through the subgraph's inputs and outputs as if the box were not there. Inner nodes get the
key "outer:inner" and `root` (the outer box they sit in). A value the outer box holds for one of the
subgraph's widget inputs reaches the inner node as a Primitive node of its own (`held`); where the box's
values do not line up with those inputs, none is taken. A box whose subgraph is not in the file stays a
plain node; a bypassed or muted box turns its inner nodes off too. Read by workflow_flow.py."""

DEPTH = 4  # subgraphs in subgraphs deeper than this stay closed
WIDGET_TYPES = {"INT", "FLOAT", "STRING", "BOOLEAN", "COMBO"}
IN, OUT = -10, -20


def _link(link):
    if isinstance(link, (list, tuple)) and len(link) >= 5:
        return {"id": link[0], "origin": link[1], "slot": link[2], "target": link[3], "target_slot": link[4],
                "type": link[5] if len(link) > 5 else None}
    if isinstance(link, dict):
        return {"id": link.get("id"), "origin": link.get("origin_id"), "slot": link.get("origin_slot"),
                "target": link.get("target_id"), "target_slot": link.get("target_slot"), "type": link.get("type")}
    return None


def _subgraphs(workflow):
    return [item for item in ((workflow.get("definitions") or {}).get("subgraphs") or []) if isinstance(item, dict)]


def has_subgraphs(workflow):
    ids = {item.get("id") for item in _subgraphs(workflow or {})}
    return bool(ids) and any(isinstance(node, dict) and node.get("type") in ids for node in workflow.get("nodes") or [])


def flatten_workflow(workflow):
    """`workflow` with its subgraphs opened up ({nodes, links}, links as lists); the workflow itself when it has none."""
    if not has_subgraphs(workflow):
        return workflow
    definitions = {item.get("id"): item for item in _subgraphs(workflow)}
    nodes, links, counter = [], [], [0]

    def wire(source, target, slot, kind):
        counter[0] += 1
        links.append([f"f{counter[0]}", source[0], source[1], target, slot, kind])
        return f"f{counter[0]}"

    def lay(level, prefix, bound, context):
        level_links = {str(item["id"]): item for item in map(_link, level.get("links") or []) if item}
        level_nodes = [node for node in level.get("nodes") or [] if isinstance(node, dict)]
        boxes = {str(node.get("id")): node for node in level_nodes
                 if node.get("type") in definitions and context["depth"] < DEPTH and node.get("type") not in context["open"]}
        opened = {}

        def source(origin, slot):
            if origin == IN:
                return bound(slot)
            box = boxes.get(str(origin))
            if box is None:
                return (f"{prefix}{origin}", slot)
            outputs = open_box(box)
            return outputs.get(slot) if outputs else None

        def open_box(box):
            key = str(box.get("id"))
            if key in opened:
                return opened[key]
            opened[key] = None  # a box fed by its own output: no source
            definition = definitions[box["type"]]
            inputs = [item for item in definition.get("inputs") or [] if isinstance(item, dict)]
            names = [item.get("name") for item in inputs]
            fed = {}
            for at, port in enumerate(box.get("inputs") or []):
                found = level_links.get(str((port or {}).get("link"))) if (port or {}).get("link") is not None else None
                if found and found["target_slot"] == at:
                    fed[port.get("name")] = source(found["origin"], found["slot"])
            widget_inputs = [item for item in inputs if item.get("type") in WIDGET_TYPES]
            raw = box.get("widgets_values")
            values = raw if isinstance(raw, list) and len(raw) == len(widget_inputs) else None
            held = {}

            def bound_inner(slot):
                name = names[slot] if 0 <= slot < len(names) else None
                if name in fed:
                    return fed[name]
                at = next((i for i, item in enumerate(widget_inputs) if item.get("name") == name), -1) if values else -1
                if at < 0:
                    return None
                if name not in held:
                    node_id = f"{prefix}{key}:in{slot}"
                    nodes.append({"id": node_id, "type": "PrimitiveNode", "title": name, "mode": 0, "inputs": [], "outputs": [],
                                  "widgets_values": [values[at]], "root": context["root"] or key, "held": True})
                    held[name] = (node_id, 0)
                return held[name]

            off = context["off"] or (box.get("mode") if box.get("mode") in (2, 4) else 0)
            outputs = lay(definition, f"{prefix}{key}:", bound_inner, {"depth": context["depth"] + 1, "root": context["root"] or key,
                                                                         "off": off, "open": context["open"] | {box["type"]}})
            opened[key] = outputs
            return outputs

        for node in level_nodes:
            if str(node.get("id")) in boxes:
                continue
            key = f"{prefix}{node.get('id')}"
            inputs = []
            for at, port in enumerate(node.get("inputs") or []):
                port = port if isinstance(port, dict) else {}
                found = level_links.get(str(port.get("link"))) if port.get("link") is not None else None
                origin = source(found["origin"], found["slot"]) if found else None
                inputs.append({**port, "link": wire(origin, key, at, found["type"] or port.get("type")) if origin else None})
            nodes.append({**node, "id": key, "inputs": inputs, **({"mode": context["off"]} if context["off"] else {}),
                          **({"root": context["root"]} if context["root"] else {})})
        for box in boxes.values():
            open_box(box)
        return {item["target_slot"]: source(item["origin"], item["slot"]) for item in level_links.values() if item["target"] == OUT}

    lay(workflow, "", lambda _slot: None, {"depth": 0, "root": None, "off": 0, "open": frozenset()})
    return {**{k: v for k, v in workflow.items() if k != "definitions"}, "nodes": nodes, "links": links}
