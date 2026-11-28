"""Recheck a workbench model choice before the new recipe and its preview assets are written."""
import os

from .output_models import validate_recipe_pick
from .recipe_schema import _model_reference_values, _workflow_identity_for_reference
from .workflow_schema import _validate_workflow


class OutputSelectionChanged(ValueError):
    pass


def _slots(workflow):
    return {(str(n["id"]), i): (category, value) for n in workflow["nodes"]
            for i, category, _, value in _model_reference_values(n) if isinstance(value, str)}


def _source_workflow(image, selections):
    from .material_assets import _image_payload

    if not isinstance(selections, list) or not 1 <= len(selections) <= 2048:
        raise ValueError("Invalid model selections")
    try:
        _, _, embedded = _image_payload(image)
    except FileNotFoundError as error:
        raise OutputSelectionChanged("Source image is unavailable") from error
    source = embedded.get("workflow")
    try:
        _validate_workflow(source)
    except ValueError as error:
        raise OutputSelectionChanged("Output workflow is unavailable") from error
    return source


def _verify_file(pick, category, identity):
    try:
        validate_recipe_pick(pick, category, identity["sha256"])
    except (KeyError, ValueError, OSError) as error:
        raise OutputSelectionChanged(str(error)) from error


def validate_output_selections(recipe, selections):
    source = _source_workflow(recipe["source_image"], selections)
    original = _slots(source)
    saved = _slots(recipe["workflow"])
    for pick in selections:
        if not isinstance(pick, dict) or type(pick.get("widget_index")) is not int:
            raise ValueError("Invalid model slot")
        node = pick.get("node_id")
        key = str(node), pick["widget_index"]
        prior, selected = original.pop(key, None), saved.get(key)
        if not prior or not selected or prior[0] != selected[0] or prior[1] != pick.get("original"):
            raise OutputSelectionChanged("Source model slot changed")
        rel = pick.get("rel")
        if not isinstance(rel, str) or selected[1] != os.path.normpath(rel):
            raise ValueError("Recipe does not use the selected path")
        identity = _workflow_identity_for_reference(source, node, prior[1])
        new_identity = _workflow_identity_for_reference(recipe["workflow"], node, selected[1])
        if not identity or not new_identity or identity["sha256"] != new_identity["sha256"]:
            raise OutputSelectionChanged("Output fingerprint changed")
        _verify_file(pick, selected[0], identity)


def apply_combo_selections(data, image, selections):
    source = _source_workflow(image, selections)
    original = _slots(source)
    source_nodes = {str(n["id"]): n for n in source["nodes"]}
    structure = data["structure"]
    slots = {s["id"]: s for s in structure["slots"] if s["kind"] == "model"}
    nodes = {n["key"]: n for n in structure["nodes"]}
    for pick in selections:
        if not isinstance(pick, dict) or type(pick.get("widget_index")) is not int:
            raise ValueError("Invalid combo selection")
        node_id = str(pick.get("node_id"))
        prior = original.pop((node_id, pick["widget_index"]), None)
        slot = slots.pop(pick.get("slot"), None)
        if not prior or not slot or prior[1] != pick.get("original"):
            raise OutputSelectionChanged("Source model slot changed")
        node = nodes[slot["node"]]
        source_node = source_nodes[node_id]
        if (node["type"] != source_node["type"] or source_node.get("mode") in (2, 4)
                or slot["widget"] != pick.get("widget")):
            raise OutputSelectionChanged("Combo node changed")
        def same(value):
            return isinstance(value, str) and os.path.normpath(value) == os.path.normpath(prior[1])

        if not same(data["values"][slot["id"]]):
            raise OutputSelectionChanged("Combo slot changed")
        identity = _workflow_identity_for_reference(source, source_node["id"], prior[1])
        if not identity:
            raise OutputSelectionChanged("Output fingerprint unavailable")
        _verify_file(pick, prior[0], identity)
        path = os.path.normpath(pick["rel"]).replace(os.sep, "/")
        name = slot["widget"]
        if slot.get("field") == "lora":
            rows = node["rows"]
            row_name = next((key for i, _, key, _ in _model_reference_values(source_node)
                             if i == pick["widget_index"]), None)
            if row_name != name or not name.startswith("lora_") or not name[5:].isdigit():
                raise OutputSelectionChanged("LoRA row changed")
            index = int(name[5:]) - 1
            if not 0 <= index < len(rows) or not rows[index]["on"] or not same(rows[index]["lora"]):
                raise OutputSelectionChanged("LoRA row changed")
            rows[index]["lora"] = path
        else:
            matches = [pair for pair in node["widgets"] if pair[0] == name]
            if len(matches) != 1 or not same(matches[0][1]):
                raise OutputSelectionChanged("Combo widget changed")
            matches[0][1] = path
        slot["folder"] = {"unet": "diffusion_models", "clip": "text_encoders"}.get(pick["type"], pick["type"])
        data["values"][slot["id"]] = path
