"""Where a saved workflow names a model file, without reading or writing any file: its nodes (those of its
subgraphs too), a value swapped everywhere it is named, the hash records the workflow carries for it
(extra.anomalous_hashes, by value or "<node id>_<value>"), and its slots, each place a node holds a model
value: (scope, node id, index), scope '' for the workflow's own nodes or a subgraph's id, index into the
node's widgets_values (a key when they are saved by name). A Power Lora Loader row is a slot of its own:
the row's index, its `lora` the value. Used by the card fix (recipe_model_fix.py) and by its presets kept in
step with it (preset_model_sync.py), which hold the same nodes under the same ids.
"""

from .recipe_constants import SHA256_PATTERN

_slashes = lambda value: str(value).replace("\\", "/")  # noqa: E731


def _swap(value, old, new):
    """`value` with every string equal to `old` (also a Power Lora Loader row's lora) as `new`; (value, count)."""
    if isinstance(value, str):
        return (new, 1) if value == old else (value, 0)
    if isinstance(value, dict):
        count = 0
        result = {}
        for key, item in value.items():
            result[key], found = _swap(item, old, new)
            count += found
        return result, count
    if isinstance(value, list):
        pairs = [_swap(item, old, new) for item in value]
        return [item for item, _ in pairs], sum(found for _, found in pairs)
    return value, 0


def _scoped_nodes(workflow):
    """[(scope, node)] of `workflow`: its own nodes (scope ''), then each subgraph definition's (scope: its id)."""
    nodes = [("", node) for node in workflow.get("nodes", []) if isinstance(node, dict)]
    definitions = workflow.get("definitions") if isinstance(workflow.get("definitions"), dict) else {}
    for subgraph in definitions.get("subgraphs", []) if isinstance(definitions.get("subgraphs"), list) else []:
        if isinstance(subgraph, dict) and isinstance(subgraph.get("nodes"), list):
            scope = str(subgraph.get("id") or "")
            nodes.extend((scope, node) for node in subgraph["nodes"] if isinstance(node, dict))
    return nodes


def _nodes(workflow):
    """Every node of `workflow`, those of its subgraph definitions too."""
    return [node for _, node in _scoped_nodes(workflow)]


def _hash_record(record):
    value = record if isinstance(record, str) else record.get("hash") if isinstance(record, dict) else ""
    value = str(value or "").strip().lower()
    return value if SHA256_PATTERN.fullmatch(value) else ""


def _record_keys(workflow, hashes, value):
    """{key: prefix} of the hash records naming `value`: by itself, or "<node id>_<value>" for a node of the workflow."""
    ids = {str(node.get("id")) for node in _nodes(workflow)}
    keys = {}
    for form in {value, _slashes(value), value.replace("/", "\\")}:
        for key in hashes:
            if key == form or (key.endswith(f"_{form}") and key[: -len(form) - 1] in ids):
                keys[key] = key[: -len(form)]
    return keys


def _hashes(workflow):
    extra = workflow.get("extra") if isinstance(workflow.get("extra"), dict) else None
    hashes = extra.get("anomalous_hashes") if extra else None
    return hashes if isinstance(hashes, dict) else None


def _rekey_hashes(workflow, old, new, identity):
    """The workflow's hash records for `old` under `new`: kept when the new file has that hash, else the new file's.
    What it did, [[key taken, record, key made]], so _put_back_hashes can undo it."""
    hashes = _hashes(workflow)
    if hashes is None:
        return []
    done = []
    for key, prefix in _record_keys(workflow, hashes, old).items():
        record = hashes.pop(key)
        same = identity["hash"] and _hash_record(record) == identity["hash"]
        hashes[f"{prefix}{new}"] = record if same else {"hash": identity["hash"], "size": identity["size"]}
        done.append([key, record, f"{prefix}{new}"])
    return done


def _put_back_hashes(workflow, done):
    """Undoes what _rekey_hashes did (`done`): the records it made go, the ones it took come back. The reverse, in
    the same form, so it can be done again."""
    hashes = _hashes(workflow)
    if hashes is None or not isinstance(done, list):
        return []
    reverse = []
    for entry in done:
        if isinstance(entry, list) and len(entry) == 3 and isinstance(entry[0], str) and isinstance(entry[2], str):
            made = hashes.pop(entry[2], None)
            hashes[entry[0]] = entry[1]
            if made is not None:
                reverse.append([entry[2], made, entry[0]])
    return reverse


def slot_value(node, index):
    """The model value a node holds at `index` (a Power Lora Loader row's lora), or None."""
    values = node.get("widgets_values")
    if isinstance(values, list):
        item = values[index] if isinstance(index, int) and 0 <= index < len(values) else None
    elif isinstance(values, dict):
        item = values.get(index) if isinstance(index, str) else None
    else:
        return None
    if isinstance(item, str):
        return item
    if isinstance(item, dict) and isinstance(item.get("lora"), str):
        return item["lora"]
    return None


def set_slot(node, index, value):
    """Puts `value` at a node's slot (in a Power Lora Loader row, its lora)."""
    values = node["widgets_values"]
    if isinstance(values[index], dict):
        values[index] = {**values[index], "lora": value}
    else:
        values[index] = value


def slots_of(workflow, value):
    """[(scope, node id, index)]: every slot of `workflow` holding `value`."""
    found = []
    for scope, node in _scoped_nodes(workflow):
        values = node.get("widgets_values")
        indexes = range(len(values)) if isinstance(values, list) else list(values) if isinstance(values, dict) else []
        for index in indexes:
            if slot_value(node, index) == value:
                found.append((scope, str(node.get("id")), index))
    return found


def node_at(workflow, scope, node_id):
    """The node of `workflow` with that scope and id, or None."""
    for node_scope, node in _scoped_nodes(workflow):
        if node_scope == scope and str(node.get("id")) == str(node_id):
            return node
    return None


def model_slots(workflow, is_model):
    """{(scope, node id, index): value} of every slot whose value `is_model(value)` says is a model file."""
    found = {}
    for scope, node in _scoped_nodes(workflow):
        values = node.get("widgets_values")
        indexes = range(len(values)) if isinstance(values, list) else list(values) if isinstance(values, dict) else []
        for index in indexes:
            value = slot_value(node, index)
            if value and is_model(value):
                found[(scope, str(node.get("id")), index)] = value
    return found
