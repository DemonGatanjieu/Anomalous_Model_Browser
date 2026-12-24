"""An SVG drawing from an AI, rebuilt from the shapes AMB knows before anything keeps or draws it.

Only listed elements and attributes go through: no scripts, event handlers, styles sheets, foreignObject, pictures or
addresses outside the drawing. `<g id="umbrella" data-caption="a red umbrella">` names a part: its words and, once the
page has drawn it (web/modules/draft_svg.js), its box go into a box prompt (draft_notes.py). `data-behind="girl"` hides
a part where that person of the draft underneath is (for_page)."""
import re
import xml.etree.ElementTree as ET

MAX_BYTES = 200 << 10
MAX_ELEMENTS = 4000
MAX_DEPTH = 40
MAX_USES = 200
MAX_PARTS = 40
NAMESPACE = "http://www.w3.org/2000/svg"
XLINK = "{http://www.w3.org/1999/xlink}href"
ID = re.compile(r"[A-Za-z][A-Za-z0-9_-]{0,63}")
LABELS = ("object", "character", "text")
TAGS = frozenset("""svg g defs symbol use title desc path rect circle ellipse line polyline polygon text tspan
    linearGradient radialGradient stop clipPath mask pattern marker filter feGaussianBlur feOffset feMerge feMergeNode
    feFlood feComposite feBlend feColorMatrix feComponentTransfer feFuncR feFuncG feFuncB feFuncA feTurbulence
    feDisplacementMap feMorphology feDropShadow""".split())
ATTRIBUTES = frozenset("""id class transform d x y x1 y1 x2 y2 cx cy r rx ry fx fy dx dy width height points viewBox
    preserveAspectRatio pathLength fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap
    stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset opacity color offset stop-color stop-opacity
    gradientUnits gradientTransform spreadMethod clip-path clip-rule clipPathUnits mask maskUnits maskContentUnits
    patternUnits patternContentUnits patternTransform markerWidth markerHeight markerUnits refX refY orient
    marker-start marker-mid marker-end filter filterUnits primitiveUnits font-family font-size font-weight font-style
    text-anchor dominant-baseline letter-spacing textLength lengthAdjust paint-order mix-blend-mode in in2 result
    stdDeviation mode operator k1 k2 k3 k4 type values tableValues slope intercept amplitude exponent baseFrequency
    numOctaves seed stitchTiles scale xChannelSelector yChannelSelector radius flood-color flood-opacity
    color-interpolation-filters href style rotate data-caption data-label data-behind""".split())
ADDRESS = re.compile(r"url\(\s*(['\"]?)(.*?)\1\s*\)", re.I | re.S)


class SvgError(ValueError):
    pass


def _plain(name):
    return name.rpartition("}")[2]


def _safe(name, value):
    """Whether an attribute's value stays inside the drawing."""
    if len(value) > MAX_BYTES or "\\" in value:
        return False
    if name == "href":
        return bool(ID.fullmatch(value[1:])) and value.startswith("#")
    if name == "id":
        return bool(ID.fullmatch(value))
    if any(not ID.fullmatch(found[1][1:]) or not found[1].startswith("#") for found in ADDRESS.findall(value)):
        return False
    rest = ADDRESS.sub("", value).lower()
    return not (name == "style" and re.search(r"url|@|expression|/\*|content\s*:", rest)) and "url(" not in rest


def _size(root):
    """The drawing's own frame: its viewBox, or its width and height."""
    box = re.split(r"[\s,]+", root.get("viewBox", "").strip())
    try:
        frame = [float(n) for n in box] if len(box) == 4 else \
            [0.0, 0.0, *(float(re.sub(r"px$", "", root.get(side, "").strip())) for side in ("width", "height"))]
    except ValueError:
        raise SvgError('The <svg> needs viewBox="0 0 width height".') from None
    if not all(-1e5 < n < 1e5 for n in frame) or min(frame[2:]) < 1:
        raise SvgError('The <svg> needs viewBox="0 0 width height" in ordinary numbers.')
    return frame


def check(text):
    """{svg (rebuilt), frame [x, y, w, h], parts [{id, label, caption, behind?}], removed [names]}, or SvgError."""
    if not isinstance(text, str) or not text.strip():
        raise SvgError("svg is the drawing as SVG text.")
    if len(text.encode("utf-8")) > MAX_BYTES:
        raise SvgError(f"The SVG is over {MAX_BYTES >> 10} KB: fewer, larger shapes draw as well.")
    if re.search(r"<!\s*(doctype|entity)", text, re.I):
        raise SvgError("Leave out <!DOCTYPE> and entities.")
    try:
        source = ET.fromstring(text.strip())
    except ET.ParseError as error:
        raise SvgError(f"Not valid XML: {error}.") from None
    if _plain(source.tag) != "svg":
        raise SvgError("The outermost element must be <svg>.")
    frame, removed, count, ids = _size(source), set(), 0, set()

    def copy(old, depth):
        nonlocal count
        count += 1
        if count > MAX_ELEMENTS or depth > MAX_DEPTH:
            raise SvgError(f"Too many shapes (at most {MAX_ELEMENTS}, {MAX_DEPTH} deep).")
        new = ET.Element(_plain(old.tag))
        for name, value in old.attrib.items():
            name = "href" if name == XLINK else name
            if name not in ATTRIBUTES or not _safe(name, value):
                removed.add(_plain(name))
            elif name == "id" and value in ids:
                raise SvgError(f'Two elements have id="{value}".')
            else:
                new.set(name, value)
                if name == "id":
                    ids.add(value)
        new.text, new.tail = old.text, old.tail
        for child in old:
            if not isinstance(child.tag, str) or _plain(child.tag) not in TAGS:
                removed.add(_plain(child.tag) if isinstance(child.tag, str) else "comment")
                if child.tail and len(new):
                    new[-1].tail = (new[-1].tail or "") + child.tail
                continue
            new.append(copy(child, depth + 1))
        return new

    root = copy(source, 1)
    _no_nested_uses(root)
    parts = []
    for group in root.iter():
        caption, behind = group.get("data-caption"), group.get("data-behind")
        if caption is None:
            continue
        if group.tag not in ("g", "path", "rect", "circle", "ellipse", "polygon", "text", "use") or not group.get("id"):
            raise SvgError('data-caption goes on a <g> with an id: <g id="umbrella" data-caption="a red umbrella">.')
        label = group.get("data-label", "text" if group.tag == "text" else "object")
        if label not in LABELS or not 1 <= len(caption.strip()) <= 1000:
            raise SvgError("data-label is object, character or text; data-caption needs 1 to 1000 characters.")
        parts.append({"id": group.get("id"), "label": label, "caption": " ".join(caption.split()),
                      **({"behind": behind} if behind else {})})
    if len(parts) > MAX_PARTS:
        raise SvgError(f"At most {MAX_PARTS} parts with data-caption: join small ones.")
    for name in ("width", "height", "id", "style", "class", "x", "y"):
        root.attrib.pop(name, None)
    root.set("viewBox", " ".join(f"{n:g}" for n in frame))
    return {"svg": _text(root), "frame": frame, "parts": parts, "removed": sorted(removed - {"xmlns", "version", "space", "role"})}


def _no_nested_uses(root):
    """Uses of uses multiply: a few lines can ask for millions of shapes."""
    uses = [node for node in root.iter("use")]
    named = {node.get("id"): node for node in root.iter() if node.get("id")}
    if len(uses) > MAX_USES or any(target is not None and next(target.iter("use"), None) is not None
                                   for target in (named.get(use.get("href", "")[1:]) for use in uses)):
        raise SvgError(f"At most {MAX_USES} <use>, and none pointing at something with a <use> in it.")


def _text(root):
    root.set("xmlns", NAMESPACE)
    return ET.tostring(root, encoding="unicode")


def for_page(svg, width, height, masks):
    """The kept drawing at `width`×`height` for the page to draw: a part with data-behind is hidden where the mask of
    that name ({name: data URI, dark on the person}) is dark. A name without a mask is told by the caller."""
    root = ET.fromstring(svg)
    for node in root.iter():
        node.tag = _plain(node.tag)
    frame = _size(root)
    root.attrib.update(width=str(width), height=str(height), preserveAspectRatio="none")
    x, y, w, h = (f"{n:g}" for n in frame)
    used = set()
    for parent in list(root.iter()):
        for at, child in enumerate(list(parent)):
            behind = child.get("data-behind")
            if behind in masks:
                used.add(behind)
                holder = ET.Element("g", {"mask": f"url(#amb-behind-{behind})"})
                holder.tail, child.tail = child.tail, None
                parent[at] = holder
                holder.append(child)
    for name in used:
        mask = ET.Element("mask", {"id": f"amb-behind-{name}", "maskUnits": "userSpaceOnUse", "x": x, "y": y, "width": w, "height": h})
        ET.SubElement(mask, "image", {"href": masks[name], "x": x, "y": y, "width": w, "height": h, "preserveAspectRatio": "none"})
        root.insert(0, mask)
    return _text(root)
