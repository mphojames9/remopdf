"""PDF -> XLSX that keeps the page's look.

Why this exists: Adobe's PDF-to-Excel export is built for tables. On a page with charts
it flattens each chart into a washed-out picture and scatters the chart's labels around
it as loose text boxes. This module rebuilds the page the way a person would in Excel:

  * big filled rectangles (KPI tiles, header bars)  -> merged, filled cells with live text
  * chart areas (bars, lines, legends, axis labels) -> one sharp picture, snapped exactly
                                                       to cell boundaries (labels stay in it)
  * everything else (titles, captions, table text)  -> ordinary cells
  * horizontal / vertical rules                     -> cell borders

Charts become pictures, not editable Excel charts: a PDF only contains the shapes of a
chart, not the numbers behind it.

Only pdfplumber (+ pypdfium2 for rendering), openpyxl and Pillow are needed; all three
are already in requirements.txt.
"""
import io
import re
from bisect import bisect_left

import pdfplumber
from openpyxl import Workbook
from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.cell.text import InlineFont
from openpyxl.drawing.image import Image as XLImage
from openpyxl.drawing.spreadsheet_drawing import AnchorMarker, TwoCellAnchor
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

# ---------------------------------------------------------------------------- tuning
MAX_PAGES = 30            # bigger documents go to the table-oriented engine instead
MAX_GRID = 600            # rows or columns; beyond this the page is too dense for a faithful grid
RENDER_DPI = 220          # resolution of the chart pictures
TILE_MIN_W, TILE_MIN_H = 30.0, 14.0     # smallest filled rectangle treated as a cell/tile
FRAME_MIN_W, FRAME_MIN_H = 120.0, 60.0  # smallest chart-area rectangle
FRAME_MIN_OBJECTS = 8     # bars / lines / curves a frame must contain to count as a chart
CLUSTER_GAP = 8.0         # graphics closer than this belong to the same drawing
CLUSTER_MIN_SOLID = 6     # a frameless drawing needs this many non-line shapes (bars, markers…)
LEGEND_GAP = 90.0         # a small drawing this close beside a chart (its legend) is merged in
EDGE_TOL_TILE, EDGE_TOL_FIGURE, EDGE_TOL_TEXT = 1.5, 3.5, 6.0


class LayoutConversionError(Exception):
    """The page could not be turned into a sensible grid."""


# ---------------------------------------------------------------------------- colours
def _hex(color):
    """pdfplumber colour (None / gray float / 1, 3 or 4 component tuple) -> 'RRGGBB' or None."""
    if color is None:
        return None
    try:
        if isinstance(color, (int, float)):
            color = (float(color),) * 3
        color = tuple(float(c) for c in color)
        if len(color) == 1:
            color = color * 3
        elif len(color) == 4:
            k = color[3]
            color = tuple((1 - c) * (1 - k) for c in color[:3])
        elif len(color) != 3:
            return None
        return "%02X%02X%02X" % tuple(max(0, min(255, round(255 * c))) for c in color)
    except (TypeError, ValueError):
        return None


def _is_white(hexcolor):
    return hexcolor is None or all(int(hexcolor[i:i + 2], 16) >= 0xF5 for i in (0, 2, 4))


# ---------------------------------------------------------------------------- fonts
_SUBSET = re.compile(r"^[A-Z]{6}\+")


def _font_parts(pdf_fontname):
    """'ABCDEF+Arial-BoldMT' -> ('Arial', bold, italic). 'Arial-Black' -> ('Arial Black', False, False)."""
    name = _SUBSET.sub("", pdf_fontname or "")
    head, *rest = re.split(r"[-,]", name, maxsplit=1) if re.search(r"[-,]", name) else (name, "")
    style = (rest[0] if rest else "").lower()
    family = re.sub(r"(PSMT|MT|PS)$", "", head)
    family = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", family).strip() or "Arial"
    bold = any(t in style for t in ("bold", "heavy", "semibold", "demi"))
    italic = any(t in style for t in ("italic", "oblique"))
    if "black" in style:
        family = f"{family} Black"  # e.g. Arial Black is its own (already heavy) family in Excel
    if family.lower().endswith(" bold"):
        family, bold = family[:-5], True
    return family, bold, italic


# ---------------------------------------------------------------------------- numbers
_NUM = re.compile(r"^-?\d{1,3}(,\d{3})+(\.\d+)?$|^-?\d+(\.\d+)?$")
_PCT = re.compile(r"^-?\d+(\.\d+)?%$")


def _as_number(text):
    """(value, number_format) when the text is a plain number or percentage, else None."""
    t = text.strip()
    if _PCT.match(t):
        decimals = len(t.rstrip("%").split(".")[1]) if "." in t else 0
        return float(t.rstrip("%")) / 100.0, "0%" if not decimals else "0." + "0" * decimals + "%"
    if _NUM.match(t):
        digits = t.replace(",", "")
        if len(digits.lstrip("-")) > 1 and digits.lstrip("-").startswith("0") and "." not in digits:
            return None  # "007", account numbers, zip codes: keep as text
        decimals = len(digits.split(".")[1]) if "." in digits else 0
        core = "#,##0" if "," in t else "0"
        return float(digits), core + ("." + "0" * decimals if decimals else "")
    return None


# ---------------------------------------------------------------------------- geometry
def _bbox(o):
    return (o["x0"], o["top"], o["x1"], o["bottom"])


def _union(a, b):
    return (min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]))


def _inside(inner, outer, slack=1.0):
    return (inner[0] >= outer[0] - slack and inner[1] >= outer[1] - slack
            and inner[2] <= outer[2] + slack and inner[3] <= outer[3] + slack)


def _center_in(box, outer):
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    return outer[0] <= cx <= outer[2] and outer[1] <= cy <= outer[3]


def _gap(a, b):
    dx = max(a[0] - b[2], b[0] - a[2], 0)
    dy = max(a[1] - b[3], b[1] - a[3], 0)
    return dx, dy


def _area(b):
    return max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])


# ---------------------------------------------------------------------------- page model
THIN = 2.5  # a filled rectangle thinner than this (pt) is a divider / rule, not a tile or a bar


def _is_thin(w, h):
    return min(w, h) <= THIN and max(w, h) >= 14


def _tiles_of(page):
    """Large, non-white, filled rectangles (the colored cells) and the thin bars that divide them."""
    page_area = max(1.0, page.width * page.height)
    tiles, dividers = [], []
    for r in page.rects:
        if not r.get("fill"):
            continue
        color = _hex(r.get("non_stroking_color"))
        w, h = r["x1"] - r["x0"], r["bottom"] - r["top"]
        if _is_thin(w, h):
            dividers.append({"box": _bbox(r), "color": color or "FFFFFF", "horizontal": w >= h})
            continue
        if color is None or _is_white(color):
            continue
        if w < TILE_MIN_W or h < TILE_MIN_H or w * h > 0.8 * page_area:
            continue
        tiles.append({"box": _bbox(r), "fill": color})
    return tiles, dividers


def _merge_touching(tiles):
    """Excel draws one colored block as several touching chunks; stitch same-colored chunks
    that line up (same width and touching, or same height and touching) back into one block."""
    tiles = [dict(t) for t in tiles]
    changed = True
    while changed:
        changed = False
        for i in range(len(tiles)):
            for j in range(i + 1, len(tiles)):
                a, b = tiles[i]["box"], tiles[j]["box"]
                if tiles[i]["fill"] != tiles[j]["fill"]:
                    continue
                same_cols = abs(a[0] - b[0]) <= 1.5 and abs(a[2] - b[2]) <= 1.5
                same_rows = abs(a[1] - b[1]) <= 1.5 and abs(a[3] - b[3]) <= 1.5
                stacked = same_cols and (abs(a[3] - b[1]) <= 1.5 or abs(b[3] - a[1]) <= 1.5)
                side_by_side = same_rows and (abs(a[2] - b[0]) <= 1.5 or abs(b[2] - a[0]) <= 1.5)
                if stacked or side_by_side:
                    tiles[i] = {"box": _union(a, b), "fill": tiles[i]["fill"]}
                    del tiles[j]
                    changed = True
                    break
            if changed:
                break
    return tiles


def _split_tiles(tiles, dividers):
    """A colored block cut by thin bars is really several tiles (e.g. a column of KPI cards).
    Bars that sit exactly on a tile's bottom/right edge become that tile's border."""
    tiles = _merge_touching(tiles)
    out = []
    for t in tiles:
        x0, y0, x1, y1 = t["box"]
        cuts_y, cuts_x = [], []
        for d in dividers:
            dx0, dy0, dx1, dy1 = d["box"]
            if d["horizontal"]:
                overlap = min(x1, dx1) - max(x0, dx0)
                cy = (dy0 + dy1) / 2
                if overlap >= 0.8 * min(dx1 - dx0, x1 - x0) and y0 + 4 < cy < y1 - 4:
                    cuts_y.append((cy, d["color"]))
            else:
                overlap = min(y1, dy1) - max(y0, dy0)
                cx = (dx0 + dx1) / 2
                if overlap >= 0.8 * min(dy1 - dy0, y1 - y0) and x0 + 4 < cx < x1 - 4:
                    cuts_x.append((cx, d["color"]))
        own_bottom = own_right = None
        for d in dividers:
            dx0, dy0, dx1, dy1 = d["box"]
            if d["horizontal"] and abs((dy0 + dy1) / 2 - y1) <= 3.0 and min(x1, dx1) - max(x0, dx0) >= 0.8 * min(dx1 - dx0, x1 - x0):
                own_bottom = d["color"]
            if not d["horizontal"] and abs((dx0 + dx1) / 2 - x1) <= 3.0 and min(y1, dy1) - max(y0, dy0) >= 0.8 * min(dy1 - dy0, y1 - y0):
                own_right = d["color"]
        cuts_y.sort()
        cuts_x.sort()
        ys = [y0] + [c[0] for c in cuts_y] + [y1]
        xs = [x0] + [c[0] for c in cuts_x] + [x1]
        for i in range(len(ys) - 1):
            for j in range(len(xs) - 1):
                last_row, last_col = i == len(ys) - 2, j == len(xs) - 2
                out.append({
                    "box": (xs[j], ys[i], xs[j + 1], ys[i + 1]), "fill": t["fill"],
                    "edge_bottom": own_bottom if last_row else cuts_y[i][1],
                    "edge_right": own_right if last_col else cuts_x[j][1],
                })
    return out


def _graphics_of(page, tiles):
    """Chart-like shapes: everything drawn that is not a tile. Only filled shapes ('bar') and
    curves count as chart evidence; lines, thin bars and unfilled boxes are just rules/borders."""
    tile_boxes = [t["box"] for t in tiles]
    out = []
    for o in page.rects:
        box = _bbox(o)
        if box in tile_boxes:
            continue
        w, h = box[2] - box[0], box[3] - box[1]
        kind = "bar" if (o.get("fill") and not _is_thin(w, h)) else "line"
        out.append({"kind": kind, "box": box})
    for o in page.curves:
        out.append({"kind": "curve", "box": _bbox(o)})
    for o in page.lines:
        out.append({"kind": "line", "box": _bbox(o)})
    return out


def _find_frames(page, tiles, graphics):
    """Chart areas drawn as an (almost) empty rectangle that holds lots of shapes."""
    figures = []
    page_area = max(1.0, page.width * page.height)
    for r in page.rects:
        w, h = r["x1"] - r["x0"], r["bottom"] - r["top"]
        if w < FRAME_MIN_W or h < FRAME_MIN_H or w * h > 0.85 * page_area:
            continue
        fill = _hex(r.get("non_stroking_color")) if r.get("fill") else None
        if fill is not None and not _is_white(fill):
            continue  # a colored block is a tile, not a chart frame
        frame = _bbox(r)
        if any(_inside(t["box"], frame) for t in tiles):
            continue  # holds tiles: a page or table border rather than a chart
        held = [g for g in graphics if g["box"] != frame and _inside(g["box"], frame, 1.5)
                and _area(g["box"]) < 0.9 * _area(frame)]
        if len(held) >= FRAME_MIN_OBJECTS:
            figures.append(frame)
    return figures


def _clusters(graphics):
    """Group shapes that touch or nearly touch (union-find over padded boxes)."""
    n = len(graphics)
    parent = list(range(n))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i in range(n):
        for j in range(i + 1, n):
            dx, dy = _gap(graphics[i]["box"], graphics[j]["box"])
            if dx <= CLUSTER_GAP and dy <= CLUSTER_GAP:
                parent[find(i)] = find(j)
    groups = {}
    for i in range(n):
        groups.setdefault(find(i), []).append(graphics[i])
    return list(groups.values())


def _find_clusters(graphics):
    """Frameless charts: a drawing made of many bars / markers / curves (not just rules)."""
    if len(graphics) > 4000:
        return []
    groups = _clusters(graphics)
    boxes = []
    for g in groups:
        box = g[0]["box"]
        for o in g[1:]:
            box = _union(box, o["box"])
        solid = sum(1 for o in g if o["kind"] != "line")
        boxes.append({"box": box, "solid": solid, "n": len(g)})
    charts = [b for b in boxes if b["solid"] >= CLUSTER_MIN_SOLID
              and (b["box"][2] - b["box"][0]) >= 50 and (b["box"][3] - b["box"][1]) >= 40]
    out = []
    for c in charts:
        box = c["box"]
        for b in boxes:  # legends: small drawings sitting beside the chart
            if b is c or b in charts or b["solid"] < 1:
                continue
            dx, dy = _gap(box, b["box"])
            bh = max(1.0, b["box"][3] - b["box"][1])
            overlap = min(box[3], b["box"][3]) - max(box[1], b["box"][1])
            if dx <= LEGEND_GAP and overlap / bh >= 0.5 and not _inside(b["box"], box):
                box = _union(box, b["box"])
        out.append(box)
    return out


def _merge_overlapping(boxes):
    boxes = list(boxes)
    changed = True
    while changed:
        changed = False
        for i in range(len(boxes)):
            for j in range(i + 1, len(boxes)):
                a, b = boxes[i], boxes[j]
                if a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]:
                    boxes[i] = _union(a, b)
                    del boxes[j]
                    changed = True
                    break
            if changed:
                break
    return boxes


def _attach_text(figure, words, tiles, *, left=30.0, right=90.0, top=10.0, bottom=25.0):
    """Pull in axis labels, legend text and data labels that sit just outside the drawing."""
    grown = (figure[0] - left, figure[1] - top, figure[2] + right, figure[3] + bottom)
    box = figure
    for w in words:
        wb = _bbox(w)
        if any(_center_in(wb, t["box"]) for t in tiles):
            continue
        if wb[0] < grown[2] and wb[2] > grown[0] and wb[1] < grown[3] and wb[3] > grown[1]:
            box = _union(box, wb)
    return box


def _clip_to_tiles(figure, tiles):
    """Never let a picture cover a tile: trim its top/bottom/left/right where they overlap."""
    x0, y0, x1, y1 = figure
    for t in tiles:
        tx0, ty0, tx1, ty1 = t["box"]
        if not (x0 < tx1 and tx0 < x1 and y0 < ty1 and ty0 < y1):
            continue
        ox, oy = min(x1, tx1) - max(x0, tx0), min(y1, ty1) - max(y0, ty0)
        if oy <= ox:  # overlap is thin vertically: trim top or bottom
            if (ty0 + ty1) / 2 <= (y0 + y1) / 2:
                y0 = max(y0, ty1)
            else:
                y1 = min(y1, ty0)
        else:
            if (tx0 + tx1) / 2 <= (x0 + x1) / 2:
                x0 = max(x0, tx1)
            else:
                x1 = min(x1, tx0)
    return (x0, y0, x1, y1)


def _figures_of(page, words, tiles, graphics):
    frames = _find_frames(page, tiles, graphics)
    live_tiles = [t for t in tiles if not any(_inside(t["box"], f) for f in frames)]
    loose = [g for g in graphics if not any(_inside(g["box"], f, 1.5) for f in frames)]
    loose = [g for g in loose if g["box"] not in frames]
    found = _find_clusters(loose)
    found = [_attach_text(b, words, live_tiles) for b in found]
    figures = _merge_overlapping(frames + found)
    figures = [_clip_to_tiles(f, live_tiles) for f in figures]
    figures = [f for f in figures if (f[2] - f[0]) > 20 and (f[3] - f[1]) > 20]
    return figures, [t for t in live_tiles if not any(_inside(t["box"], f) for f in figures)]


# ---------------------------------------------------------------------------- text
def _words_of(page):
    return page.extract_words(
        x_tolerance=1.5, y_tolerance=2, keep_blank_chars=False, use_text_flow=False,
        extra_attrs=["fontname", "size", "non_stroking_color"],
    )


def _style_of(word):
    family, bold, italic = _font_parts(word.get("fontname"))
    color = _hex(word.get("non_stroking_color")) or "000000"
    return {"font": family, "size": round(float(word.get("size") or 10), 1), "bold": bold, "italic": italic, "color": color}


def _lines_of(words):
    """Words -> lines (same baseline) -> segments (split where the gap is a column gap)."""
    ordered = sorted(words, key=lambda w: (w["top"], w["x0"]))
    lines = []
    for w in ordered:
        size = float(w.get("size") or 10)
        for line in lines:
            if abs(line["top"] - w["top"]) <= max(2.0, 0.4 * size):
                line["words"].append(w)
                break
        else:
            lines.append({"top": w["top"], "words": [w]})
    segments = []
    for line in lines:
        ws = sorted(line["words"], key=lambda w: w["x0"])
        current = [ws[0]]
        for prev, w in zip(ws, ws[1:]):
            size = float(prev.get("size") or 10)
            if w["x0"] - prev["x1"] > max(0.9 * size, 6.0):
                segments.append(_segment(current))
                current = []
            current.append(w)
        segments.append(_segment(current))
    return segments


def _segment(words):
    runs = []
    for w in words:
        style = _style_of(w)
        if runs and runs[-1][1] == style:
            runs[-1][0] += " " + w["text"]
        else:
            if runs:
                runs[-1][0] += " "  # keep the space between differently styled words
            runs.append([w["text"], style])
    return {
        "text": " ".join(w["text"] for w in words),
        "runs": [(t, s) for t, s in runs],
        "box": (min(w["x0"] for w in words), min(w["top"] for w in words),
                max(w["x1"] for w in words), max(w["bottom"] for w in words)),
    }


# ---------------------------------------------------------------------------- grid
def _snap(edges, value, tol):
    """Reuse an existing edge within tol, otherwise add one. Returns the edge used."""
    i = bisect_left(edges, value)
    best = None
    for j in (i - 1, i):
        if 0 <= j < len(edges) and abs(edges[j] - value) <= tol:
            if best is None or abs(edges[j] - value) < abs(best - value):
                best = edges[j]
    if best is not None:
        return best
    edges.insert(i, value)
    return value


def _index(edges, value):
    i = bisect_left(edges, value)
    cands = [j for j in (i - 1, i) if 0 <= j < len(edges)]
    return min(cands, key=lambda j: abs(edges[j] - value))


def _alignments(segments):
    """Spot right-aligned columns: several segments share a right edge but not a left edge."""
    def shared(vals, v):
        return sum(1 for x in vals if abs(x - v) <= 1.5)
    lefts = [s["box"][0] for s in segments]
    rights = [s["box"][2] for s in segments]
    for s in segments:
        s["align"] = "right" if (shared(rights, s["box"][2]) >= 3 and shared(lefts, s["box"][0]) < 3) else "left"


# ---------------------------------------------------------------------------- build sheet
def _band_of(seg, vedges, hedges, page_width):
    """The cell a piece of text sits in according to the page's own borders / tile edges:
    (left, right) between the nearest vertical edges beside it, (top, bottom) between the
    nearest horizontal edges above and below it. None where the text is not boxed in."""
    x0, y0, x1, y1 = seg["box"]
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    lefts = [x for x, a, b in vedges if a - 2 <= cy <= b + 2 and x <= cx]
    rights = [x for x, a, b in vedges if a - 2 <= cy <= b + 2 and x > cx]
    cols = None
    if lefts and rights:
        left, right = max(lefts), min(rights)
        if right - left <= 0.8 * page_width:
            cols = (left, right)
    tops = [y for y, a, b in hedges if a - 2 <= cx <= b + 2 and y <= cy]
    bots = [y for y, a, b in hedges if a - 2 <= cx <= b + 2 and y > cy]
    rows = None
    if tops and bots:
        top, bottom = max(tops), min(bots)
        if bottom - top <= max(30.0, 3.5 * (y1 - y0)):
            rows = (top, bottom)
    return cols, rows


def _build_sheet(ws, page):
    words = _words_of(page)
    tiles_all, dividers = _tiles_of(page)
    graphics = _graphics_of(page, tiles_all)
    figures, tiles = _figures_of(page, words, tiles_all, graphics)
    dividers = [d for d in dividers if not any(_inside(d["box"], f, 1.5) for f in figures)]
    tiles = _split_tiles(tiles, dividers)

    # text that is part of a chart stays in the chart's picture
    free_words = [w for w in words if not any(_center_in(_bbox(w), f) for f in figures)]
    segments = _lines_of(free_words)

    # rules: long thin lines (and thin colored bars) outside the charts become borders
    rules = []
    for d in dividers:
        if _is_white(d["color"]) or any(_center_in(d["box"], t["box"]) for t in tiles_all):
            continue  # white bars only matter where they cut a tile (handled above)
        rules.append(("h" if d["horizontal"] else "v", d["box"], d["color"]))
    for ln in page.lines:
        box = _bbox(ln)
        if any(_inside(box, f, 1.5) for f in figures):
            continue
        w, h = box[2] - box[0], box[3] - box[1]
        if h <= 1.0 and w >= 40:
            rules.append(("h", box, _hex(ln.get("stroking_color")) or "A6A6A6"))
        elif w <= 1.0 and h >= 14:
            rules.append(("v", box, _hex(ln.get("stroking_color")) or "A6A6A6"))

    # who owns each piece of text: the smallest tile around it. A tile whose text has several
    # column-separated pieces on one line is a table header band, not a card: it only paints
    # color, and its text becomes ordinary cells (one per column).
    tiles_by_size = sorted(tiles, key=lambda t: _area(t["box"]))
    owner = {}
    for s in segments:
        for t in tiles_by_size:
            if _center_in(s["box"], t["box"]):
                owner[id(s)] = t
                break
    for t in tiles:
        mine = [s for s in segments if owner.get(id(s)) is t]
        tops = [round(s["box"][1] / 2.0) for s in mine]
        t["band"] = len(tops) != len(set(tops))  # two pieces share a line

    def in_card(s):
        t = owner.get(id(s))
        return t is not None and not t["band"]

    free = [s for s in segments if not in_card(s)]

    # the page's own borders and tile edges define cells: text boxed in by them lives in that cell
    vedges, hedges = [], []
    for t in tiles:
        x0, y0, x1, y1 = t["box"]
        vedges += [(x0, y0, y1), (x1, y0, y1)]
        hedges += [(y0, x0, x1), (y1, x0, x1)]
    for kind, box, _ in rules:
        if kind == "v":
            vedges.append(((box[0] + box[2]) / 2, box[1], box[3]))
        else:
            hedges.append(((box[1] + box[3]) / 2, box[0], box[2]))
    for s in free:
        s["cols"], s["rows"] = _band_of(s, vedges, hedges, page.width)
    _alignments([s for s in free if not s["cols"]])

    # ---- edges: structure first, then text that is not already boxed in
    xs, ys = [], []
    for t in sorted(tiles, key=lambda t: -_area(t["box"])):
        for v in (t["box"][0], t["box"][2]):
            _snap(xs, v, EDGE_TOL_TILE)
        for v in (t["box"][1], t["box"][3]):
            _snap(ys, v, EDGE_TOL_TILE)
    fig_boxes = []
    for f in figures:
        sx0, sx1 = _snap(xs, f[0], EDGE_TOL_FIGURE), _snap(xs, f[2], EDGE_TOL_FIGURE)
        sy0, sy1 = _snap(ys, f[1], EDGE_TOL_FIGURE), _snap(ys, f[3], EDGE_TOL_FIGURE)
        fig_boxes.append((sx0, sy0, sx1, sy1))
    for kind, box, _ in rules:
        if kind == "h":
            _snap(ys, (box[1] + box[3]) / 2, EDGE_TOL_TILE)
            _snap(xs, box[0], EDGE_TOL_TEXT)
            _snap(xs, box[2], EDGE_TOL_TEXT)
        else:
            _snap(xs, (box[0] + box[2]) / 2, EDGE_TOL_TILE)
            _snap(ys, box[1], EDGE_TOL_TILE)
            _snap(ys, box[3], EDGE_TOL_TILE)
    for s in free:
        if not s["cols"]:
            _snap(xs, s["box"][2] if s["align"] == "right" else s["box"][0], EDGE_TOL_TEXT)
        if not s["rows"]:
            _snap(ys, s["box"][1], EDGE_TOL_TILE)
            _snap(ys, s["box"][3], EDGE_TOL_TILE)

    if len(xs) < 2 or len(ys) < 2:
        raise LayoutConversionError("nothing on the page to lay out")
    if len(xs) > MAX_GRID or len(ys) > MAX_GRID:
        raise LayoutConversionError("page is too dense for a faithful grid")

    ncols, nrows = len(xs) - 1, len(ys) - 1
    ci = lambda v: _index(xs, v)
    ri = lambda v: _index(ys, v)

    # ---- sizes (pt -> Excel units)
    for c in range(ncols):
        ws.column_dimensions[get_column_letter(c + 1)].width = max(0.1, (xs[c + 1] - xs[c]) * 96 / 72 / 7)
    for r in range(nrows):
        ws.row_dimensions[r + 1].height = min(409.0, max(1.0, ys[r + 1] - ys[r]))

    merged = []  # (r0, c0, r1, c1) 0-based inclusive

    def occupied(r0, c0, r1, c1):
        return any(r0 <= m[2] and m[0] <= r1 and c0 <= m[3] and m[1] <= c1 for m in merged)

    def merged_range_at(r, c):
        for m in merged:
            if m[0] <= r <= m[2] and m[1] <= c <= m[3]:
                return m
        return None

    # ---- tiles: fill + (merge when it is a card that carries text)
    tile_text = {id(t): [] for t in tiles}
    for s in segments:
        if in_card(s):
            tile_text[id(owner[id(s)])].append(s)
    for t in sorted(tiles, key=lambda t: -_area(t["box"])):
        x0, y0, x1, y1 = t["box"]
        r0, r1, c0, c1 = ri(y0), ri(y1) - 1, ci(x0), ci(x1) - 1
        if r1 < r0 or c1 < c0:
            continue
        fill = PatternFill("solid", fgColor="FF" + t["fill"])
        for r in range(r0, r1 + 1):
            for c in range(c0, c1 + 1):
                ws.cell(row=r + 1, column=c + 1).fill = fill
        if t.get("edge_bottom"):
            for c in range(c0, c1 + 1):
                _add_border(ws.cell(row=r1 + 1, column=c + 1), bottom=Side(style="thin", color="FF" + t["edge_bottom"]))
        if t.get("edge_right"):
            for r in range(r0, r1 + 1):
                _add_border(ws.cell(row=r + 1, column=c1 + 1), right=Side(style="thin", color="FF" + t["edge_right"]))
        segs = sorted(tile_text[id(t)], key=lambda s: (round(s["box"][1]), s["box"][0]))
        if not segs or occupied(r0, c0, r1, c1):
            continue
        if (r1, c1) != (r0, c0):
            ws.merge_cells(start_row=r0 + 1, start_column=c0 + 1, end_row=r1 + 1, end_column=c1 + 1)
            merged.append((r0, c0, r1, c1))
        _write_tile_text(ws.cell(row=r0 + 1, column=c0 + 1), segs, t["box"])

    # ---- free text (including table cells)
    taken = {}
    for s in sorted(free, key=lambda s: (s["box"][1], s["box"][0])):
        x0, y0, x1, y1 = s["box"]
        if s["cols"]:
            c0 = max(0, min(ncols - 1, ci(s["cols"][0])))
            c1 = max(c0, min(ncols - 1, ci(s["cols"][1]) - 1))
            left, right = s["cols"]
            cx, bcx = (x0 + x1) / 2, (left + right) / 2
            if abs(cx - bcx) <= 4.0 and (right - left) > (x1 - x0) + 8:
                align, indent = "center", 0
            elif right - x1 <= 8.0 and x0 - left > 8.0:
                align, indent = "right", 0
            else:
                align, indent = "left", max(0, min(10, round(((x0 - left) * 96 / 72) / 9)))
        else:
            right_aligned = s["align"] == "right"
            c0 = c1 = max(0, min(ncols - 1, (ci(x1) - 1) if right_aligned else ci(x0)))
            align, indent = ("right" if right_aligned else "left"), 0
        if s["rows"]:
            r0 = max(0, min(nrows - 1, ri(s["rows"][0])))
            r1 = max(r0, min(nrows - 1, ri(s["rows"][1]) - 1))
        else:
            r0 = max(0, min(nrows - 1, ri(y0)))
            r1 = max(r0, min(nrows - 1, ri(y1) - 1))
        inside = merged_range_at(r0, c0)
        if inside:  # lands on a merged card: keep the words by adding them to it
            cell = ws.cell(row=inside[0] + 1, column=inside[1] + 1)
            cell.value = f"{cell.value} {s['text']}" if isinstance(cell.value, str) else s["text"]
            continue
        if (r0, c0) in taken:  # two bits of text in one cell (e.g. wrapped lines): join them
            cell = ws.cell(row=r0 + 1, column=c0 + 1)
            cell.value = f"{cell.value} {s['text']}"
            continue
        taken[(r0, c0)] = True
        if (r1 > r0 or c1 > c0) and not occupied(r0, c0, r1, c1):
            ws.merge_cells(start_row=r0 + 1, start_column=c0 + 1, end_row=r1 + 1, end_column=c1 + 1)
            merged.append((r0, c0, r1, c1))
            col_width_pt = xs[c1 + 1] - xs[c0]
        else:
            col_width_pt = xs[c0 + 1] - xs[c0]
        _write_free_text(ws.cell(row=r0 + 1, column=c0 + 1), s, align, indent, col_width_pt)

    # ---- rules -> borders
    for kind, box, color in rules:
        side = Side(style="thin", color="FF" + color)
        if kind == "h":
            r = ri((box[1] + box[3]) / 2) - 1
            if r < 0:
                continue
            for c in range(ci(box[0]), min(ncols, ci(box[2]))):
                _add_border(ws.cell(row=r + 1, column=c + 1), bottom=side)
        else:
            c = ci((box[0] + box[2]) / 2) - 1
            if c < 0:
                continue
            for r in range(ri(box[1]), min(nrows, ri(box[3]))):
                _add_border(ws.cell(row=r + 1, column=c + 1), right=side)

    # ---- charts as pictures, snapped to cell boundaries
    for (x0, y0, x1, y1), raw in zip(fig_boxes, figures):
        clip = (max(page.bbox[0], min(raw[0], x0)), max(page.bbox[1], min(raw[1], y0)),
                min(page.bbox[2], max(raw[2], x1)), min(page.bbox[3], max(raw[3], y1)))
        png = _render(page, clip)
        img = XLImage(io.BytesIO(png))
        anchor = TwoCellAnchor(editAs="oneCell")
        anchor._from = AnchorMarker(col=ci(x0), colOff=0, row=ri(y0), rowOff=0)
        anchor.to = AnchorMarker(col=ci(x1), colOff=0, row=ri(y1), rowOff=0)
        img.anchor = anchor
        ws.add_image(img)

    ws.sheet_view.showGridLines = False
    ws.sheet_view.zoomScale = 100
    ws.page_setup.orientation = "landscape" if page.width > page.height else "portrait"
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    return {"figures": len(figures), "tiles": len(tiles), "segments": len(segments), "rows": nrows, "cols": ncols}


def _add_border(cell, **sides):
    b = cell.border
    cell.border = Border(left=sides.get("left", b.left), right=sides.get("right", b.right),
                         top=sides.get("top", b.top), bottom=sides.get("bottom", b.bottom))


def _inline(style):
    return InlineFont(rFont=style["font"], sz=style["size"], b=style["bold"], i=style["italic"], color="FF" + style["color"])


def _font(style):
    return Font(name=style["font"], size=style["size"], bold=style["bold"], italic=style["italic"], color="FF" + style["color"])


def _write_tile_text(cell, segs, tile_box):
    """Rich text (each line keeps its own font, size and colour), aligned the way the PDF has it."""
    lines = []
    for s in segs:
        if lines and abs(lines[-1]["top"] - s["box"][1]) <= 2.0:
            lines[-1]["segs"].append(s)
        else:
            lines.append({"top": s["box"][1], "segs": [s]})
    tx0, ty0, tx1, ty1 = tile_box
    tcx, th = (tx0 + tx1) / 2, max(1.0, ty1 - ty0)
    first = lines[0]["segs"][0]["box"]
    if abs((first[0] + first[2]) / 2 - tcx) <= 4.0:
        horizontal = "center"
    elif tx1 - first[2] <= 8.0 and first[0] - tx0 > 8.0:
        horizontal = "right"
    else:
        horizontal = "left"
    indent = 0
    if horizontal == "left":
        indent = max(0, min(15, round(((first[0] - tx0) * 96 / 72) / 9)))
    block_top = min(s["box"][1] for s in segs)
    block_bottom = max(s["box"][3] for s in segs)
    rel = ((block_top + block_bottom) / 2 - ty0) / th
    vertical = "top" if rel < 0.30 else ("bottom" if rel > 0.70 else "center")

    blocks = []
    for li, line in enumerate(lines):
        for si, s in enumerate(line["segs"]):
            for ri_, (text, style) in enumerate(s["runs"]):
                blocks.append(TextBlock(_inline(style), text))
            if si < len(line["segs"]) - 1:
                blocks.append(TextBlock(_inline(line["segs"][si]["runs"][-1][1]), "  "))
        if li < len(lines) - 1:
            blocks.append(TextBlock(_inline(line["segs"][-1]["runs"][-1][1]), "\n"))
    if len(lines) == 1 and len(lines[0]["segs"]) == 1 and len(lines[0]["segs"][0]["runs"]) == 1:
        text, style = lines[0]["segs"][0]["runs"][0]
        cell.value = text
        cell.font = _font(style)
    else:
        cell.value = CellRichText(*blocks)
    cell.alignment = Alignment(horizontal=horizontal, vertical=vertical, wrap_text=len(lines) > 1, indent=indent)


def _write_free_text(cell, seg, align, indent, col_width_pt):
    runs = seg["runs"]
    number = _as_number(seg["text"]) if len(runs) == 1 else None
    # a numeric cell that is too narrow for its digits would show ####: keep those as text
    fits = (seg["box"][2] - seg["box"][0]) * 1.15 + 6.0 <= col_width_pt
    if number and fits:
        cell.value, cell.number_format = number
        cell.font = _font(runs[0][1])
    elif len(runs) == 1:
        cell.value = runs[0][0]
        cell.font = _font(runs[0][1])
    else:
        cell.value = CellRichText(*[TextBlock(_inline(style), text) for text, style in runs])
    cell.alignment = Alignment(horizontal=align, vertical="center", wrap_text=False, indent=indent if align == "left" else 0)


def _render(page, box):
    """Crop of the PDF page as a PNG (vector artwork rendered sharply, labels included)."""
    image = page.crop(box).to_image(resolution=RENDER_DPI).original.convert("RGB")
    out = io.BytesIO()
    image.save(out, format="PNG", optimize=True)
    return out.getvalue()


# ---------------------------------------------------------------------------- public API
def _is_rotated(page):
    """Pages stored with a /Rotate flag come out with transformed coordinates; not handled."""
    return bool(getattr(page, "rotation", 0) % 360)


def analyze_pdf(pdf_bytes):
    """Cheap look at the PDF: does it have chart graphics (so the layout engine should be used)?"""
    info = {"pages": 0, "figures": 0}
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
        info["pages"] = len(pdf.pages)
        if info["pages"] > MAX_PAGES:
            return info
        for page in pdf.pages:
            if _is_rotated(page):
                continue  # not supported: leave such documents to the table-oriented engine
            words = _words_of(page)
            tiles, _ = _tiles_of(page)
            figures, _ = _figures_of(page, words, tiles, _graphics_of(page, tiles))
            info["figures"] += len(figures)
    return info


def pdf_to_layout_xlsx(pdf_bytes):
    """Convert a PDF to an .xlsx that looks like it. Returns (bytes, stats)."""
    wb = Workbook()
    wb.remove(wb.active)
    stats = {"pages": 0, "figures": 0, "tiles": 0}
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
        if len(pdf.pages) > MAX_PAGES:
            raise LayoutConversionError(f"more than {MAX_PAGES} pages")
        for n, page in enumerate(pdf.pages, start=1):
            if _is_rotated(page):
                raise LayoutConversionError("rotated pages are not supported")
            ws = wb.create_sheet(title=f"Page {n}")
            page_stats = _build_sheet(ws, page)
            stats["pages"] += 1
            stats["figures"] += page_stats["figures"]
            stats["tiles"] += page_stats["tiles"]
    if not wb.sheetnames:
        raise LayoutConversionError("empty document")
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue(), stats
