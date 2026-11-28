"""Recheck a workbench model choice before the new recipe and its preview assets are written."""
import os

from .material_assets import _image_payload
from .output_models import validate_recipe_pick
from .recipe_schema import _model_reference_values, _workflow_identity_for_reference
from .workflow_schema import _validate_workflow


class OutputSelectionChanged(ValueError):
    pass


def _slots(workflow):
    return {(str(n["id"]), i): (category, value) for n in workflow["nodes"]
            for i, category, _, value in _model_reference_values(n) if isinstance(value, str)}


def validate_output_selections(recipe, selections):
    if not isinstance(selections, list) or not 1 <= len(selections) <= 2048:
        raise ValueError("Invalid model selections")
    _, _, embedded = _image_payload(recipe["source_image"])
    source = embedded.get("workflow")
    try:
        _validate_workflow(source)
    except ValueError as error:
        raise OutputSelectionChanged("Output workflow is unavailable") from error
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
        try:
            validate_recipe_pick(pick, selected[0], identity["sha256"])
        except (KeyError, ValueError, OSError) as error:
            raise OutputSelectionChanged(str(error)) from error
