"""Small, deterministic BODY-18 changes in a metric 2D plane. Never mutate the source preset."""
import math
from copy import deepcopy

from . import pose_presets as presets
from .pose_render import SWAP

ACTIONS = {
    "hand": ("higher", "lower", "raise", "on_hip", "by_face"),
    "arm": ("open", "close", "bend", "straighten"),
    "leg": ("lift_knee", "bend", "straighten"),
    "head": ("tilt_left", "tilt_right", "straight"),
    "torso": ("lean_left", "lean_right"),
    "feet": ("wider", "closer"),
    "hide": ("lower_body", "wrists", "ankles", "left_hand", "right_hand", "left_foot", "right_foot"),
}
HIDE = {"lower_body": range(8, 14), "wrists": (4, 7), "ankles": (10, 13),
        "left_hand": (7,), "right_hand": (4,), "left_foot": (13,), "right_foot": (10,)}


def _point(p, angle, length):
    return [p[0] + length * math.cos(angle), p[1] + length * math.sin(angle)]


def _angle(a, b):
    return math.atan2(b[1] - a[1], b[0] - a[0])


def _need(points, *ids):
    if any(points[i] is None for i in ids):
        raise ValueError("This preset lacks the requested joints. Choose a fuller pose.")


def _reach(points, start, target, side):
    """Solve shoulder/elbow/wrist or hip/knee/ankle, retaining the bend side when possible."""
    root, mid, end = points[start:start+3]
    a, b = math.dist(root, mid), math.dist(mid, end)
    if min(a, b) < 1e-6:
        raise ValueError("Coincident joints. Choose a different pose.")
    wanted = math.dist(root, target)
    d = min(a+b, max(abs(a-b)+1e-6, wanted))
    cross = (end[0]-root[0])*(mid[1]-root[1]) - (end[1]-root[1])*(mid[0]-root[0])
    direction = _angle(root, target) if wanted else _angle(root, end)
    cosine = (a*a+d*d-b*b)/(2*a*d)
    theta = math.acos(min(1, max(-1, cosine)))
    points[start+1] = _point(root, direction + math.copysign(theta, cross or -side), a)
    points[start+2] = _point(root, direction, d)
    return abs(d-wanted) > 1e-5


def _limb(points, start, action, side):
    _need(points, start, start+1, start+2)
    root, mid, end = points[start:start+3]
    a, b = math.dist(root, mid), math.dist(mid, end)
    if min(a, b) < 1e-6:
        raise ValueError("Coincident joints. Choose a different pose.")
    if action in ("open", "close", "lift_knee"):
        angle = _angle(root, mid)
        if action == "lift_knee":
            # A knee raised to the side, shin hanging down.
            angle = -.35 if side > 0 else math.pi+.35
            lower = math.pi/2
        else:
            turn = side * (-.35 if action == "open" else .35)
            angle += turn
            lower = _angle(mid, end) + turn
        points[start+1] = _point(root, angle, a)
        points[start+2] = _point(points[start+1], lower, b)
        return False
    if action in ("bend", "straighten"):
        delta = 0 if action == "straighten" else side * (1.2 if start >= 8 else -1.45)
        points[start+2] = _point(mid, _angle(root, mid) + delta, b)
        return False
    if action == "raise":
        target = [root[0] + side*.32*a, root[1] - .92*(a+b)]
    elif action == "on_hip":
        hip = start+6
        _need(points, hip)
        # Aim for the waist above the hip marker, within the reach of a bent elbow.
        target = [points[hip][0], points[hip][1] - .75*b]
    elif action == "by_face":
        _need(points, 0)
        target = [points[0][0]+side*a*.48, points[0][1]+.16*a]
    elif action in ("higher", "lower"):
        target = [end[0], end[1] + (-.22 if action == "higher" else .22)*b]
    else:
        target = [end[0] + side*(.18 if action == "wider" else -.18)*b, end[1]]
    clipped = [target[0], min(.99, max(.01, target[1]))]
    return _reach(points, start, clipped, side) or clipped != target


def _turn(points, part, action, side):
    _need(points, 1)
    if part == "head":
        _need(points, 0)
        center = points[1]
        group = (0, 14, 15, 16, 17)
        turn = -math.pi/2 - _angle(center, points[0]) if action == "straight" else side*.22
    else:
        _need(points, 8, 11)
        center = [(a+b)/2 for a, b in zip(points[8], points[11])]
        group = (*range(8), 14, 15, 16, 17)
        turn = side*.12
    for i in group:
        if points[i]:
            points[i] = _point(center, _angle(center, points[i])+turn, math.dist(center, points[i]))


def _apply(points, hidden, name, action):
    prefix, _, part = name.rpartition("_")
    paired = part in ("hand", "arm", "leg")
    if (action not in ACTIONS.get(part, ()) or (prefix not in ("left", "right") if paired else name != part)):
        raise ValueError("Unknown pose action. See get_toolbox(skill='poses').")
    if part == "hide":
        hidden.update(i for i in HIDE[action] if points[i])
        return False
    # Anatomical left normally projects to screen right. Back-facing figures reverse this.
    facing = -1 if points[2] and points[5] and points[5][0] < points[2][0] else 1
    if part in ("head", "torso"):
        _turn(points, part, action, facing if action.endswith("left") else -facing)
        return False
    if part == "feet":
        right = _limb(points, 8, action, -facing)
        return _limb(points, 11, action, facing) or right
    left = prefix == "left"
    start = (8 if part == "leg" else 2) + (3 if left else 0)
    return _limb(points, start, action, facing if left else -facing)


def adjust(source, person, changes, view):
    if type(person) is not int or not 1 <= person <= len(source["people"]):
        raise ValueError("person starts at 1 and must exist in the selected pose.")
    if not isinstance(changes, dict) or len(changes) > 8 or any(
            not isinstance(k, str) or not isinstance(v, str) for k, v in changes.items()):
        raise ValueError("adjust takes up to eight part/action pairs.")
    pose = deepcopy(presets.skeleton(source))
    pose["aspect"] = source["aspect"]
    pose["view"].update(view)
    idx = person - 1
    width = pose.get("ratio", presets.ASPECTS[pose["aspect"]])
    flip = pose["view"].get("flip", False)
    order = SWAP if flip else range(18)
    original = pose["people"][idx]

    def project(p):
        return [width*(1-p[0] if flip else p[0]), p[1]] if p else None

    points = [project(original[i]) for i in order]
    initial = deepcopy(points)
    hidden = {order[i] for i in pose["hidden"][idx]}
    limited = []
    for name, action in changes.items():
        before = deepcopy(points)
        clamped = _apply(points, hidden, name, action)
        if any(p and not (0 <= p[0] <= width and 0 <= p[1] <= 1) for p in points):
            points = before
            clamped = True
        if clamped:
            limited.append(name)
    for i, point in enumerate(points):
        if point and point != initial[i]:
            x, y = point
            original[order[i]] = [1-x/width if flip else x/width, y]
    pose["hidden"][idx] = sorted(order[i] for i in hidden)
    presets.skeleton(pose)
    return pose, limited
