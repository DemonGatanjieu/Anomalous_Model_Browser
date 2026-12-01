"""Render the proof sheet in Pillow when the native worker is unavailable."""
import base64
import io
import math

from PIL import Image

_GUTTER = 22
_DIGITS = (0o75557, 0o26227, 0o71747, 0o71717, 0o55711, 0o74717, 0o74757, 0o71111, 0o75757, 0o75717)


def _label(sheet, x, y, number):
    for digit in str(number):
        bits = _DIGITS[int(digit)]
        for row in range(5):
            for col in range(3):
                if bits & (1 << (14 - row * 3 - col)):
                    sheet.putpixel((x + col, y + row), (245,) * 3)
        x += 4


def _ruler(sheet, panel):
    x, y, w, h = panel["sheet_xywh"]
    for axis, (length, across) in enumerate(((w, h), (h, w))):
        first, last = panel["crop_px"][axis::2]
        previous = -16
        for pct in range(0, 101, 10):
            source = panel["source_px"][axis] * pct / 100
            if not first <= source < last:
                continue
            at = int((source - first) * length / (last - first))
            if at - previous < 16:
                continue
            previous = at
            if axis == 0:
                _label(sheet, min(x + at, sheet.width - 12), y - 10, pct)
            else:
                _label(sheet, x - 17, min(y + at, sheet.height - 5), pct)
            for tick in range(0, across, 5):
                point = (x + at, y + tick) if axis == 0 else (x + tick, y + at)
                value = 35 if sum(sheet.getpixel(point)) > 384 else 220
                sheet.putpixel(point, (value,) * 3)


def _tile(path, region, limit):
    x, y, w, h = region
    with Image.open(path, formats=("PNG", "JPEG", "WEBP")) as image:
        sw, sh = image.size
        if sw * sh > 32_000_000:
            raise ValueError("Image exceeds 32 megapixels")
        left, top, right, bottom = (math.floor(value + 0.5) for value in
                                    (x * sw, y * sh, min(x + w, 1) * sw, min(y + h, 1) * sh))
        width, height = right - left, bottom - top
        if min(width, height) < 8:
            raise ValueError("Crop must be at least 8 pixels across")
        crop = [left, top, right, bottom]
        scale = min(min(limit, width * 4) / width, min(limit, height * 4) / height)
        shape = tuple(max(1, math.floor(d * scale + 0.5)) for d in (width, height))
        tile = image.crop(crop).resize(shape, Image.Resampling.BILINEAR).convert("RGB")
    return tile, [sw, sh], crop


def proof_sheet(paths, region, size, grid):
    cols = min(len(paths), 2)
    cell = size // cols
    pad = _GUTTER if grid else 0
    sheet = Image.new("RGB", (cell * cols, cell * math.ceil(len(paths) / cols)), (28,) * 3)
    panels = []
    for i, path in enumerate(paths):
        tile, source, crop = _tile(path, region, cell - pad)
        x, y = cell * (i % cols) + pad, cell * (i // cols) + pad
        sheet.paste(tile, (x, y))
        panels.append({"source_px": source, "crop_px": crop, "sheet_xywh": [x, y, *tile.size]})
    width = max(x + w for x, _, w, _ in (p["sheet_xywh"] for p in panels))
    height = max(y + h for _, y, _, h in (p["sheet_xywh"] for p in panels))
    sheet = sheet.crop((0, 0, width, height))
    if grid:
        for panel in panels:
            _ruler(sheet, panel)
    data = io.BytesIO()
    sheet.save(data, "JPEG", quality=86)
    return {"panels": panels, "data": base64.b64encode(data.getvalue()).decode("ascii")}
