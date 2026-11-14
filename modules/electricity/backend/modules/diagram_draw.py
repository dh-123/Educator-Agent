from typing import Dict, Any, List, Tuple
from PIL import Image, ImageDraw, ImageFont
import os


ColorTuple = Tuple[int, int, int]


W, H = 800, 420
M = 50


def _pt(x: float, y: float) -> Tuple[int, int]:
    return int(x), int(y)


def _get_font(size: int = 15) -> ImageFont.ImageFont:
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    ]
    for fp in candidates:
        if os.path.exists(fp):
            try:
                return ImageFont.truetype(fp, size)
            except Exception:
                continue
    return ImageFont.load_default()


def _parse_color(value: Any, default: ColorTuple = (52, 152, 219)) -> ColorTuple:
    if isinstance(value, (list, tuple)) and len(value) >= 3:
        return tuple(int(max(0, min(255, v))) for v in value[:3])  # type: ignore
    if isinstance(value, str) and value.startswith("#") and len(value) in (7, 9):
        try:
            return tuple(int(value[i:i + 2], 16) for i in (1, 3, 5))  # type: ignore
        except ValueError:
            pass
    return default


def _bounds_from_targets(targets: List[str], centers: Dict[str, Tuple[int, int]], pad: int = 30) -> Tuple[int, int, int, int] | None:
    points = [centers[t] for t in targets if t in centers]
    if not points:
        return None
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    return (
        max(0, min(xs) - pad),
        max(0, min(ys) - pad),
        min(W, max(xs) + pad),
        min(H, max(ys) + pad),
    )


def _center_of_targets(targets: List[str], centers: Dict[str, Tuple[int, int]]) -> Tuple[int, int] | None:
    points = [centers[t] for t in targets if t in centers]
    if not points:
        return None
    x = sum(p[0] for p in points) / len(points)
    y = sum(p[1] for p in points) / len(points)
    return int(x), int(y)


def _resolve_structure(spec: Dict[str, Any], r_map: Dict[str, float]) -> Tuple[List[str], List[Dict[str, Any]], Dict[str, Any]]:
    structure = spec.get("structure") if isinstance(spec.get("structure"), dict) else {}
    bulb_ids = list(r_map.keys())

    raw_series = structure.get("series") if isinstance(structure.get("series"), list) else []
    seen_ids = set()
    series_ids: List[str] = []
    for sid in raw_series:
        if sid in r_map and sid not in seen_ids:
            series_ids.append(sid)
            seen_ids.add(sid)
    if not series_ids and bulb_ids:
        series_ids = [bulb_ids[0]]

    remaining = [bid for bid in bulb_ids if bid not in series_ids]
    parallel_descs: List[Dict[str, Any]] = []
    raw_parallel = structure.get("parallel") if isinstance(structure.get("parallel"), list) else []
    for desc in raw_parallel:
        if not isinstance(desc, dict):
            continue
        branch_ids = []
        seen_branch: set[str] = set()
        for bid in desc.get("bulbs", []):
            if bid in r_map and bid not in seen_branch:
                branch_ids.append(bid)
                seen_branch.add(bid)
        if not branch_ids and remaining:
            branch_ids = [remaining.pop(0)]
        if not branch_ids:
            continue
        for bid in branch_ids:
            if bid in remaining:
                remaining.remove(bid)
        parallel_descs.append({
            "bulbs": branch_ids,
            "switch": bool(desc.get("switch")),
            "switch_state": str(desc.get("switch_state", "open")).lower(),
        })

    while remaining:
        parallel_descs.append({
            "bulbs": [remaining.pop(0)],
            "switch": False,
            "switch_state": "open",
        })

    if not parallel_descs:
        parallel_descs.append({
            "bulbs": [],
            "switch": False,
            "switch_state": "open",
        })

    flags = {
        "series_switch": bool(structure.get("series_switch")),
        "series_switch_state": str(structure.get("series_switch_state", "open")).lower(),
    }

    return series_ids, parallel_descs, flags


def _alpha_label(idx: int) -> str:
    idx += 1
    label = ""
    while idx > 0:
        idx, rem = divmod(idx - 1, 26)
        label = chr(65 + rem) + label
    return label


def _build_display_labels(bulbs: List[Dict[str, Any]]) -> Dict[str, str]:
    labels: Dict[str, str] = {}
    used: set[str] = set()
    next_index = 0

    def next_label() -> str:
        nonlocal next_index
        candidate = _alpha_label(next_index)
        next_index += 1
        while candidate in used:
            candidate = _alpha_label(next_index)
            next_index += 1
        return candidate

    for bulb in bulbs:
        bulb_id = str(bulb.get("id"))
        explicit = bulb.get("label")
        candidate: str | None = None
        if isinstance(explicit, str):
            trimmed = explicit.strip().upper()
            if trimmed and trimmed.isalpha() and trimmed not in used:
                candidate = trimmed
        if candidate is None:
            candidate = next_label()
        labels[bulb_id] = candidate
        used.add(candidate)
    return labels


def _apply_focus_regions(canvas: Image.Image, centers: Dict[str, Tuple[int, int]], focus_specs: List[Dict[str, Any]] | None, font: ImageFont.ImageFont) -> Image.Image:
    if not focus_specs:
        return canvas
    base = canvas.convert("RGBA")
    overlay = Image.new("RGBA", base.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay, "RGBA")
    for spec in focus_specs:
        targets = spec.get("targets") or []
        if not isinstance(targets, list):
            continue
        bounds = _bounds_from_targets(targets, centers, pad=int(spec.get("pad", 30)))
        if not bounds:
            continue
        color = _parse_color(spec.get("color"), (243, 156, 18))
        alpha = int(spec.get("alpha", 90))
        outline_alpha = int(spec.get("outline_alpha", alpha + 60))
        draw.rounded_rectangle(
            bounds,
            radius=int(spec.get("radius", 18)),
            fill=(color[0], color[1], color[2], max(0, min(255, alpha))),
            outline=(color[0], color[1], color[2], max(0, min(255, outline_alpha))),
            width=2,
        )
        label = spec.get("label")
        if label:
            label_pos = (bounds[0] + 10, bounds[1] + 10)
            draw.text(
                label_pos,
                str(label),
                fill=(color[0], color[1], color[2], 255),
                font=font,
            )
    merged = Image.alpha_composite(base, overlay)
    return merged.convert("RGB")


def _draw_callouts(canvas: Image.Image, centers: Dict[str, Tuple[int, int]], callouts: List[Dict[str, Any]] | None,
                   font_main: ImageFont.ImageFont, font_small: ImageFont.ImageFont) -> Image.Image:
    if not callouts:
        return canvas
    canvas = canvas.copy()
    draw = ImageDraw.Draw(canvas)
    for spec in callouts:
        targets = spec.get("targets") or []
        if not isinstance(targets, list):
            continue
        anchor = _center_of_targets(targets, centers)
        if anchor is None:
            continue
        text = str(spec.get("text", ""))
        if not text:
            continue
        color = _parse_color(spec.get("color"), (52, 152, 219))
        align = (spec.get("align") or "right").lower()
        offset = spec.get("offset")
        if isinstance(offset, (list, tuple)) and len(offset) >= 2:
            dx, dy = int(offset[0]), int(offset[1])
        else:
            dx, dy = (140, -40) if align == "right" else (-180, -40)
        box_anchor = (anchor[0] + dx, anchor[1] + dy)
        bbox = draw.multiline_textbbox((0, 0), text, font=font_main)
        box_w = bbox[2] - bbox[0] + 24
        box_h = bbox[3] - bbox[1] + 24
        if align == "left" and (isinstance(offset, (list, tuple)) is False):
            box_anchor = (anchor[0] - box_w - 40, anchor[1] + dy)
        box = (box_anchor[0], box_anchor[1], box_anchor[0] + box_w, box_anchor[1] + box_h)
        draw.rounded_rectangle(box, radius=14, fill=(255, 255, 255), outline=color, width=2)
        draw.multiline_text((box[0] + 12, box[1] + 12), text, font=font_main, fill=color)
        badge = spec.get("badge")
        if badge:
            badge_text = str(badge)
            badge_bbox = draw.textbbox((0, 0), badge_text, font=font_small)
            badge_w = badge_bbox[2] - badge_bbox[0] + 12
            badge_h = badge_bbox[3] - badge_bbox[1] + 6
            badge_box = (box[0] - 4, box[1] - badge_h - 6, box[0] - 4 + badge_w, box[1] - 6)
            draw.rounded_rectangle(badge_box, radius=8, fill=color)
            draw.text((badge_box[0] + 6, badge_box[1] + 3), badge_text, font=font_small, fill=(255, 255, 255))
        # connector
        draw.ellipse((anchor[0] - 4, anchor[1] - 4, anchor[0] + 4, anchor[1] + 4), fill=color)
        connector_to = (
            box[0] + (box_w if align == "right" else 0),
            box[1] + box_h / 2,
        )
        draw.line([anchor, connector_to], fill=color, width=2)
    return canvas


def _draw_legend(canvas: Image.Image, legend_spec: Dict[str, Any] | None, font_main: ImageFont.ImageFont,
                 font_small: ImageFont.ImageFont) -> Image.Image:
    if not legend_spec:
        return canvas
    items = legend_spec.get("items") or []
    if not items:
        return canvas
    canvas = canvas.copy()
    draw = ImageDraw.Draw(canvas)
    margin = 20
    cell_h = 26
    width = max(120, max(draw.textlength(str(it.get("label", "")), font=font_small) + 40 for it in items))
    height = cell_h * len(items) + 20
    if legend_spec.get("title"):
        height += 30
    x0 = canvas.width - width - margin
    y0 = margin
    draw.rounded_rectangle((x0, y0, x0 + width, y0 + height), radius=14, fill=(255, 255, 255), outline=(200, 200, 200))
    cursor_y = y0 + 12
    title = legend_spec.get("title")
    if title:
        draw.text((x0 + 16, cursor_y), str(title), font=font_main, fill=(70, 70, 70))
        cursor_y += 24
    for it in items:
        color = _parse_color(it.get("color"), (52, 152, 219))
        draw.rectangle((x0 + 16, cursor_y, x0 + 36, cursor_y + 14), fill=color, outline=(60, 60, 60))
        draw.text((x0 + 44, cursor_y - 4), str(it.get("label", "")), font=font_small, fill=(60, 60, 60))
        cursor_y += cell_h
    return canvas


def _draw_battery(d: ImageDraw.ImageDraw, x: int, y: int):
    """电池符号（长=正极，短=负极）"""
    d.line([(x - 8, y - 18), (x - 8, y + 18)], fill=(0, 0, 0), width=2)
    d.line([(x + 8, y - 28), (x + 8, y + 28)], fill=(0, 0, 0), width=2)


def _draw_bulb(d: ImageDraw.ImageDraw, x: int, y: int, label: str):
    r = 18
    d.ellipse([(x - r, y - r), (x + r, y + r)], outline=(0, 0, 0), width=2)
    # 引脚（左右短线）
    d.line([(x - r - 18, y), (x - r, y)], fill=(0, 0, 0), width=2)
    d.line([(x + r, y), (x + r + 18, y)], fill=(0, 0, 0), width=2)
    # 灯丝（简单锯齿线，增强识别度）
    xs = list(range(x - r + 6, x + r - 5, 4))
    if len(xs) >= 2:
        pts = []
        up = True
        for xx in xs:
            yy = y - (6 if up else -6)
            pts.append((xx, yy))
            up = not up
        d.line(pts, fill=(0, 0, 0), width=2)

    font = _get_font(18)
    bbox = d.textbbox((0, 0), label, font=font)
    text_w = bbox[2] - bbox[0]
    text_h = bbox[3] - bbox[1]
    tx = x - text_w / 2
    ty = y - r - text_h - 6
    d.text((tx, ty), label, fill=(0, 0, 0), font=font)


def _draw_emphasis(d: ImageDraw.ImageDraw, x: int, y: int, dir_: str, pct: float | None = None):
    # 为保持电路图整洁，此函数现在留空。需要标注时再扩展。
    return


def _draw_node(d: ImageDraw.ImageDraw, x: int, y: int):
    d.ellipse([(x - 3, y - 3), (x + 3, y + 3)], fill=(0, 0, 0))


def _draw_branch_bulb(d: ImageDraw.ImageDraw, x_left: int, x_right: int, y: int, label: str):
    """在两条竖直母线 x_left/x_right 之间画一个支路灯泡并连线。"""
    xm = (x_left + x_right) // 2
    # 连接母线
    d.line([(x_left, y), (xm - 18, y)], fill=(0, 0, 0), width=3)
    _draw_bulb(d, xm, y, label)
    d.line([(xm + 18, y), (x_right, y)], fill=(0, 0, 0), width=3)


def _draw_textbook_switch_inline(d: ImageDraw.ImageDraw, x_start: int, y: int, open_state: bool = True) -> Tuple[int, Tuple[int, int]]:
    """在导线上绘制教材风格的开关，返回右侧导线继续的位置与开关坐标。"""
    contact = 20
    gap = 16
    lever_height = 16
    left_contact_end = x_start + contact
    right_contact_start = left_contact_end + gap
    right_contact_end = right_contact_start + contact

    d.line([(x_start, y), (left_contact_end, y)], fill=(0, 0, 0), width=3)
    if open_state:
        lever_peak = (left_contact_end + 10, y - lever_height)
        d.line([(left_contact_end, y), lever_peak], fill=(0, 0, 0), width=3)
        d.line([(right_contact_start, y), (right_contact_end, y)], fill=(0, 0, 0), width=3)
    else:
        d.line([(left_contact_end, y), (right_contact_start, y)], fill=(0, 0, 0), width=3)
        d.line([(right_contact_start, y), (right_contact_end, y)], fill=(0, 0, 0), width=3)

    return right_contact_end, (left_contact_end, y)


def render_diagram_png(spec: Dict[str, Any], out_path: str) -> str:
    """Render a minimal schematic from a tiny spec. Supports: series / parallel / series_parallel."""
    img = Image.new("RGB", (W, H), (255, 255, 255))
    d = ImageDraw.Draw(img)

    layout = (spec.get("layout") or "series_parallel").lower()
    style = (spec.get("style") or "simple").lower()
    bulbs: List[Dict[str, Any]] = spec.get("bulbs", [])
    # 便于查布置信息
    R_map = {str(b.get("id")): b.get("R") for b in bulbs}
    display_labels = _build_display_labels(bulbs)
    sw = spec.get("switch") or {}
    series_switch_active = bool(sw.get("present")) and str(sw.get("position", "series")).lower() == "series"
    series_switch_open = str(sw.get("state", "open")).lower() == "open"
    centers: Dict[str, Tuple[int, int]] = {}

    # Common rails
    y_mid = H // 2
    x0 = M
    x1 = W - M

    # Battery on the far left（教材风格的 series_parallel 改在底边居中画电池）
    if not (style == "textbook" and layout == "series_parallel"):
        _draw_battery(d, x0 + 10, y_mid)
        d.line([(x0, y_mid), (x0 + 24, y_mid)], fill=(0, 0, 0), width=3)
        _draw_node(d, x0 + 24, y_mid)
        centers["battery"] = (x0 + 10, y_mid)
        centers["node_left"] = (x0 + 24, y_mid)

    if layout == "series":
        # battery — [A] — [B] — [C] —
        xs = [x0 + 100, x0 + 240, x0 + 380]
        labs = [str(b.get("id", chr(65 + i))) for i, b in enumerate(bulbs[:3])]
        # 左段导线
        d.line([(x0 + 24, y_mid), (xs[0] - 36, y_mid)], fill=(0, 0, 0), width=3)
        for i, lab in enumerate(labs):
            _draw_bulb(d, xs[i], y_mid, display_labels.get(lab, str(lab)))
            centers[lab] = (xs[i], y_mid)
            emp = emphasis.get(lab)
            if emp:
                _draw_emphasis(d, xs[i], y_mid, emp.get("dir"), emp.get("pct"))
            # 段间导线
            if i < len(labs) - 1:
                d.line([(xs[i] + 36, y_mid), (xs[i + 1] - 36, y_mid)], fill=(0, 0, 0), width=3)
        # 右段导线
        tail_start = xs[-1] + 36
        if series_switch_active and not (style == "textbook" and layout == "series_parallel"):
            switch_start = x1 - 220
            d.line([(tail_start, y_mid), (switch_start, y_mid)], fill=(0, 0, 0), width=3)
            after, center = _draw_textbook_switch_inline(
                d,
                switch_start,
                y_mid,
                open_state=series_switch_open,
            )
            d.line([(after, y_mid), (x1 - 40, y_mid)], fill=(0, 0, 0), width=3)
            centers["switch"] = center
        else:
            d.line([(tail_start, y_mid), (x1 - 60, y_mid)], fill=(0, 0, 0), width=3)

    elif layout == "parallel":
        # battery — node — branches (A, B, C) — node —
        left = x0 + 140
        right = x1 - 100
        top = y_mid - 80
        mid = y_mid
        bot = y_mid + 80
        d.line([(x0 + 24, mid), (left, mid)], fill=(0, 0, 0), width=3)
        if series_switch_active and not (style == "textbook" and layout == "series_parallel"):
            switch_start = x1 - 220
            d.line([(right, mid), (switch_start, mid)], fill=(0, 0, 0), width=3)
            after, center = _draw_textbook_switch_inline(
                d,
                switch_start,
                mid,
                open_state=series_switch_open,
            )
            d.line([(after, mid), (x1 - 40, mid)], fill=(0, 0, 0), width=3)
            centers["switch"] = center
        else:
            d.line([(right, mid), (x1 - 60, mid)], fill=(0, 0, 0), width=3)
        # 左右母线（并联框架）
        d.line([(left, top), (left, bot)], fill=(0, 0, 0), width=3)
        d.line([(right, top), (right, bot)], fill=(0, 0, 0), width=3)
        branches = [top + 40, mid, bot - 40]
        labs = [str(b.get("id", chr(65 + i))) for i, b in enumerate(bulbs[:3])]
        for i, yy in enumerate(branches[: len(labs)]):
            _draw_branch_bulb(d, left, right, yy, display_labels.get(labs[i], str(labs[i])))
            centers[labs[i]] = ((left + right) // 2, yy)
            emp = emphasis.get(labs[i])
            if emp:
                xm = (left + right) // 2
                _draw_emphasis(d, xm, yy, emp.get("dir"), emp.get("pct"))
        # 节点圆点
        _draw_node(d, left, mid)
        _draw_node(d, right, mid)
        centers["node_branch_left"] = (left, mid)
        centers["node_branch_right"] = (right, mid)

    else:  # series_parallel
        if style == "textbook":
            left = x0 + 90
            right = x1 - 90
            top = y_mid - 120
            bottom = y_mid + 120
            branch_left = right - 210
            branch_right = right - 100

            bat_x = left + 70
            _draw_battery(d, bat_x, bottom)
            d.line([(left, bottom), (bat_x - 8, bottom)], fill=(0, 0, 0), width=3)
            d.line([(bat_x + 8, bottom), (right, bottom)], fill=(0, 0, 0), width=3)
            d.line([(left, bottom), (left, top)], fill=(0, 0, 0), width=3)
            d.line([(right, bottom), (right, top)], fill=(0, 0, 0), width=3)

            centers["battery"] = (bat_x, bottom)
            centers["loop_top"] = ((left + right) // 2, top)
            centers["loop_bottom"] = ((left + right) // 2, bottom)

            main_series, parallel_descs, _ = _resolve_structure(spec, R_map)

            top_y = top
            prev_x = left + 40
            d.line([(left, top_y), (prev_x, top_y)], fill=(0, 0, 0), width=3)
            series_count = len(main_series)
            available = max(branch_left - prev_x - 40, 100)
            stride = available / max(series_count, 1) if series_count else available
            for idx, lab in enumerate(main_series):
                cx = int(prev_x + (idx + 0.5) * stride)
                before = cx - 36
                d.line([(prev_x if idx == 0 else centers[main_series[idx - 1]][0] + 36, top_y), (before, top_y)], fill=(0, 0, 0), width=3)
                _draw_bulb(d, cx, top_y, display_labels.get(lab, str(lab)))
                centers[lab] = (cx, top_y)
                prev_x = cx + 36
            last_series_x = centers[main_series[-1]][0] + 36 if main_series else prev_x
            d.line([(last_series_x, top_y), (branch_left, top_y)], fill=(0, 0, 0), width=3)

            branch_count = max(1, len(parallel_descs))
            branch_top = top + 40
            branch_bottom = bottom - 50
            d.line([(branch_left, top_y), (branch_left, branch_top)], fill=(0, 0, 0), width=3)
            d.line([(branch_right, top_y), (branch_right, branch_top)], fill=(0, 0, 0), width=3)
            d.line([(branch_left, branch_top), (branch_left, branch_bottom)], fill=(0, 0, 0), width=3)
            d.line([(branch_right, branch_top), (branch_right, branch_bottom)], fill=(0, 0, 0), width=3)
            d.line([(branch_right, branch_bottom), (right, branch_bottom)], fill=(0, 0, 0), width=3)

            centers["node_branch_left"] = (branch_left, branch_top + (branch_bottom - branch_top) // 2)
            centers["node_branch_right"] = (branch_right, branch_top + (branch_bottom - branch_top) // 2)

            if branch_count > 1:
                effective_gap = (branch_bottom - branch_top - 40) / (branch_count - 1)
            else:
                effective_gap = 0

            for idx, branch in enumerate(parallel_descs):
                yy = branch_top + 20 + idx * effective_gap
                y_int = int(yy)
                bulbs_in_branch = [bid for bid in branch.get("bulbs", []) if bid in R_map]
                wire_left = branch_left
                if branch.get("switch"):
                    wire_left, switch_center = _draw_textbook_switch_inline(
                        d,
                        branch_left,
                        y_int,
                        open_state=(branch.get("switch_state") != "closed"),
                    )
                    centers[f"switch_branch_{idx}"] = switch_center
                if not bulbs_in_branch:
                    d.line([(wire_left, y_int), (branch_right, y_int)], fill=(0, 0, 0), width=2)
                    continue
                if len(bulbs_in_branch) == 1:
                    bid = bulbs_in_branch[0]
                    _draw_branch_bulb(d, wire_left, branch_right, y_int, display_labels.get(bid, str(bid)))
                    centers[bid] = ((wire_left + branch_right) // 2, y_int)
                else:
                    span = 52
                    start = (wire_left + branch_right) // 2 - span * (len(bulbs_in_branch) - 1) // 2
                    for j, bid in enumerate(bulbs_in_branch):
                        bx = start + j * span
                        _draw_bulb(d, bx, y_int, display_labels.get(bid, str(bid)))
                        centers[bid] = (bx, y_int)
                    left_join = start - 18
                    right_join = start + span * (len(bulbs_in_branch) - 1) + 18
                    d.line([(wire_left, y_int), (left_join, y_int)], fill=(0, 0, 0), width=2)
                    d.line([(right_join, y_int), (branch_right, y_int)], fill=(0, 0, 0), width=2)
        else:
            # 现有简化风格
            left_A = x0 + 110
            node_l = x0 + 260
            node_r = x0 + 480
            main_series, parallel_descs, _ = _resolve_structure(spec, R_map)
            # 左侧导线与串联灯
            d.line([(x0 + 24, y_mid), (left_A - 36, y_mid)], fill=(0, 0, 0), width=3)
            if main_series:
                seg = 60
                for idx, lab in enumerate(main_series):
                    bx = left_A + idx * seg
                    _draw_bulb(d, bx, y_mid, display_labels.get(lab, str(lab)))
                    centers[lab] = (bx, y_mid)
                    empA = emphasis.get(lab)
                    if empA:
                        _draw_emphasis(d, bx, y_mid, empA.get("dir"), empA.get("pct"))
                d.line([(left_A + seg * len(main_series) - 24, y_mid), (node_l, y_mid)], fill=(0, 0, 0), width=3)
            else:
                d.line([(left_A, y_mid), (node_l, y_mid)], fill=(0, 0, 0), width=3)
            _draw_node(d, node_l, y_mid)
            centers["node_branch_left"] = (node_l, y_mid)
            # 并联母线
            d.line([(node_l, y_mid - 90), (node_l, y_mid + 90)], fill=(0, 0, 0), width=3)
            d.line([(node_r, y_mid - 90), (node_r, y_mid + 90)], fill=(0, 0, 0), width=3)
            branch_gap = 70
            for idx, branch in enumerate(parallel_descs):
                yy = y_mid - 50 + idx * branch_gap
                bulbs_in_branch = branch.get("bulbs", [])
                wire_left = node_l
                if branch.get("switch"):
                    wire_left, switch_center = _draw_textbook_switch_inline(
                        d,
                        node_l,
                        yy,
                        open_state=(branch.get("switch_state") != "closed"),
                    )
                    centers[f"switch_branch_{idx}"] = switch_center
                if bulbs_in_branch:
                    for j, bid in enumerate(bulbs_in_branch):
                        y_pos = yy + j * 34
                        _draw_branch_bulb(d, wire_left, node_r, y_pos, display_labels.get(bid, str(bid)))
                        centers[bid] = ((wire_left + node_r) // 2, y_pos)
                        emp = emphasis.get(bid)
                        if emp:
                            _draw_emphasis(d, (wire_left + node_r) // 2, y_pos, emp.get("dir"), emp.get("pct"))
                else:
                    d.line([(wire_left, yy), (node_r, yy)], fill=(0, 0, 0), width=2)
            _draw_node(d, node_r, y_mid)
            centers["node_branch_right"] = (node_r, y_mid)
            if series_switch_active:
                switch_start = x1 - 220
                d.line([(node_r, y_mid), (switch_start, y_mid)], fill=(0, 0, 0), width=3)
                after, center = _draw_textbook_switch_inline(
                    d,
                    switch_start,
                    y_mid,
                    open_state=series_switch_open,
                )
                d.line([(after, y_mid), (x1 - 40, y_mid)], fill=(0, 0, 0), width=3)
                centers["switch"] = center
            else:
                d.line([(node_r, y_mid), (x1 - 60, y_mid)], fill=(0, 0, 0), width=3)

    # Optional series switch
    # series 开关在各布局中已经处理

    # Caption (battery V)
    # 电压等数值标注会影响整洁度，暂不绘制

    font_main = _get_font(16)
    font_small = _get_font(13)
    img = _apply_focus_regions(img, centers, spec.get("focus_regions"), font_small)
    img = _draw_callouts(img, centers, spec.get("callouts"), font_main, font_small)
    img = _draw_legend(img, spec.get("legend"), font_main, font_small)

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    img.save(out_path, format="PNG")
    return out_path


def render_diagram_svg(spec: Dict[str, Any], out_path: str) -> str:
    """Render a crisp SVG schematic (especially for textbook style)."""
    layout = (spec.get("layout") or "series_parallel").lower()
    style = (spec.get("style") or "simple").lower()
    bulbs: List[Dict[str, Any]] = spec.get("bulbs", [])
    R_map = {str(b.get("id")): b.get("R") for b in bulbs}
    display_labels = _build_display_labels(bulbs)
    sw = spec.get("switch") or {}
    series_switch_active = bool(sw.get("present")) and str(sw.get("position", "series")).lower() == "series"
    series_switch_open = str(sw.get("state", "open")).lower() == "open"
    centers: Dict[str, Tuple[int, int]] = {}

    # Helpers
    def bulb_svg(cx, cy, lab):
        r = 18
        parts = []
        parts.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="#000" stroke-width="2"/>')
        # pins
        parts.append(f'<line x1="{cx - r - 18}" y1="{cy}" x2="{cx - r}" y2="{cy}" stroke="#000" stroke-width="2"/>')
        parts.append(f'<line x1="{cx + r}" y1="{cy}" x2="{cx + r + 18}" y2="{cy}" stroke="#000" stroke-width="2"/>')
        # filament zigzag
        xs = list(range(cx - r + 6, cx + r - 5, 4))
        if len(xs) >= 2:
            up = True
            pts = []
            for xx in xs:
                yy = cy - (6 if up else -6)
                pts.append((xx, yy))
                up = not up
            path_d = 'M ' + ' L '.join(f'{x},{y}' for x, y in pts)
            parts.append(f'<path d="{path_d}" stroke="#000" stroke-width="2" fill="none"/>')
        label_text = display_labels.get(str(lab), str(lab))
        parts.append(
            f'<text x="{cx}" y="{cy - r - 12}" font-size="16" fill="#000" text-anchor="middle">{label_text}</text>'
        )
        return '\n'.join(parts)

    def battery_svg(x, y):
        return '\n'.join([
            f'<line x1="{x - 8}" y1="{y - 18}" x2="{x - 8}" y2="{y + 18}" stroke="#000" stroke-width="2"/>',
            f'<line x1="{x + 8}" y1="{y - 28}" x2="{x + 8}" y2="{y + 28}" stroke="#000" stroke-width="2"/>'
        ])

    svg = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}"',
        '     shape-rendering="geometricPrecision">',
        '  <style>',
        '    * { font-family: "DejaVu Sans", "Noto Sans CJK", Arial, sans-serif; }',
        '    .wire { stroke:#000; stroke-width:3; stroke-linecap:round; stroke-linejoin:round; fill:none; }',
        '    .thin { stroke-width:2; }',
        '    .lbl { font-size:14px; fill:#000; }',
        '    .note { font-size:12px; fill:#555; }',
        '  </style>'
    ]

    y_mid = H // 2
    x0 = M
    x1 = W - M

    main_series, parallel_descs, _ = _resolve_structure(spec, R_map)

    if layout == 'series_parallel' and style == 'textbook':
        left = x0 + 90
        right = x1 - 90
        top = y_mid - 120
        bottom = y_mid + 120
        branch_left = right - 210
        branch_right = right - 100

        svg.append(f'<line x1="{left}" y1="{top}" x2="{left}" y2="{bottom}" class="wire"/>')
        svg.append(f'<line x1="{right}" y1="{top}" x2="{right}" y2="{bottom}" class="wire"/>')
        bat_x = left + 70
        svg.append(f'<line x1="{left}" y1="{bottom}" x2="{bat_x - 8}" y2="{bottom}" class="wire"/>')
        svg.append(f'<line x1="{bat_x + 8}" y1="{bottom}" x2="{right}" y2="{bottom}" class="wire"/>')
        svg.append(battery_svg(bat_x, bottom))
        centers["battery"] = (bat_x, bottom)

        top_y = top
        prev_x = left + 40
        svg.append(f'<line x1="{left}" y1="{top_y}" x2="{prev_x}" y2="{top_y}" class="wire"/>')
        series_count = len(main_series)
        available = max(branch_left - prev_x - 40, 100)
        stride = available / max(series_count, 1) if series_count else available
        for idx, lab in enumerate(main_series):
            cx = int(prev_x + (idx + 0.5) * stride)
            svg.append(f'<line x1="{prev_x if idx == 0 else centers[main_series[idx - 1]][0] + 36}" y1="{top_y}" x2="{cx - 36}" y2="{top_y}" class="wire"/>')
            svg.append(bulb_svg(cx, top_y, lab))
            centers[lab] = (cx, top_y)
            prev_x = cx + 36
        last_series_x = centers[main_series[-1]][0] + 36 if main_series else prev_x
        svg.append(f'<line x1="{last_series_x}" y1="{top_y}" x2="{branch_left}" y2="{top_y}" class="wire"/>')
        svg.append(f'<line x1="{branch_left}" y1="{top_y}" x2="{right}" y2="{top_y}" class="wire"/>')

        branch_top = top + 40
        branch_bottom = bottom - 50
        svg.append(f'<line x1="{branch_left}" y1="{top_y}" x2="{branch_left}" y2="{branch_top}" class="wire"/>')
        svg.append(f'<line x1="{branch_right}" y1="{top_y}" x2="{branch_right}" y2="{branch_top}" class="wire"/>')
        svg.append(f'<line x1="{branch_left}" y1="{branch_top}" x2="{branch_left}" y2="{branch_bottom}" class="wire"/>')
        svg.append(f'<line x1="{branch_right}" y1="{branch_top}" x2="{branch_right}" y2="{branch_bottom}" class="wire"/>')
        svg.append(f'<line x1="{branch_right}" y1="{branch_bottom}" x2="{right}" y2="{branch_bottom}" class="wire"/>')

        branch_count = max(1, len(parallel_descs))
        effective_gap = (branch_bottom - branch_top - 40) / (branch_count - 1) if branch_count > 1 else 0
        for idx, branch in enumerate(parallel_descs):
            yy = int(branch_top + 20 + idx * effective_gap)
            bulbs_in_branch = branch.get("bulbs", [])
            wire_left = branch_left
            if branch.get("switch"):
                contact = 20
                gap = 16
                left_contact_end = wire_left + contact
                right_contact_start = left_contact_end + gap
                right_contact_end = right_contact_start + contact
                svg.append(f'<line x1="{wire_left}" y1="{yy}" x2="{left_contact_end}" y2="{yy}" class="wire"/>')
                if branch.get("switch_state") != "closed":
                    svg.append(f'<line x1="{left_contact_end}" y1="{yy}" x2="{left_contact_end+10}" y2="{yy-16}" class="wire"/>')
                    svg.append(f'<line x1="{right_contact_start}" y1="{yy}" x2="{right_contact_end}" y2="{yy}" class="wire"/>')
                else:
                    svg.append(f'<line x1="{left_contact_end}" y1="{yy}" x2="{right_contact_start}" y2="{yy}" class="wire"/>')
                    svg.append(f'<line x1="{right_contact_start}" y1="{yy}" x2="{right_contact_end}" y2="{yy}" class="wire"/>')
                wire_left = right_contact_end
            if bulbs_in_branch:
                sub_spacing = 52
                start = (wire_left + branch_right) // 2 - sub_spacing * (len(bulbs_in_branch) - 1) // 2
                for j, bid in enumerate(bulbs_in_branch):
                    bx = start + j * sub_spacing
                    svg.append(bulb_svg(bx, yy, bid))
                    centers[bid] = (bx, yy)
                left_join = start - 18
                right_join = start + sub_spacing * (len(bulbs_in_branch) - 1) + 18
                svg.append(f'<line x1="{wire_left}" y1="{yy}" x2="{left_join}" y2="{yy}" class="wire"/>')
                svg.append(f'<line x1="{right_join}" y1="{yy}" x2="{branch_right}" y2="{yy}" class="wire"/>')
            else:
                svg.append(f'<line x1="{wire_left}" y1="{yy}" x2="{branch_right}" y2="{yy}" class="wire"/>')
    else:
        # fallback: draw a simple main line with A and a right parallel frame
        svg.append(battery_svg(x0 + 10, y_mid))
        main_line_end = x1 - 60
        svg.append(f'<line x1="{x0}" y1="{y_mid}" x2="{x0 + 24}" y2="{y_mid}" class="wire"/>')
        cursor = x0 + 24
        if main_series:
            seg = 60
            for idx, lab in enumerate(main_series):
                bx = cursor + 80 + idx * seg
                svg.append(f'<line x1="{cursor}" y1="{y_mid}" x2="{bx - 36}" y2="{y_mid}" class="wire"/>')
                svg.append(bulb_svg(bx, y_mid, lab))
                centers[lab] = (bx, y_mid)
                cursor = bx + 36
        else:
            bx = cursor + 80
            svg.append(f'<line x1="{cursor}" y1="{y_mid}" x2="{bx - 36}" y2="{y_mid}" class="wire"/>')
            svg.append(bulb_svg(bx, y_mid, 'A'))
            centers['A'] = (bx, y_mid)
            cursor = bx + 36
        node_l = cursor + 60
        node_r = node_l + 200
        svg.append(f'<line x1="{cursor}" y1="{y_mid}" x2="{node_l}" y2="{y_mid}" class="wire"/>')
        top = y_mid - 80
        bot = y_mid + 80
        svg.append(f'<line x1="{node_l}" y1="{top}" x2="{node_l}" y2="{bot}" class="wire"/>')
        svg.append(f'<line x1="{node_r}" y1="{top}" x2="{node_r}" y2="{bot}" class="wire"/>')
        for idx, branch in enumerate(parallel_descs):
            yy = y_mid - 40 + idx * 60
            bulbs_in_branch = branch.get("bulbs", [])
            wire_left = node_l
            if branch.get("switch"):
                contact = 16
                gap = 14
                left_contact_end = wire_left + contact
                right_contact_start = left_contact_end + gap
                right_contact_end = right_contact_start + contact
                svg.append(f'<line x1="{wire_left}" y1="{yy}" x2="{left_contact_end}" y2="{yy}" class="wire"/>')
                if branch.get("switch_state") != "closed":
                    svg.append(f'<line x1="{left_contact_end}" y1="{yy}" x2="{left_contact_end+8}" y2="{yy-14}" class="wire"/>')
                    svg.append(f'<line x1="{right_contact_start}" y1="{yy}" x2="{right_contact_end}" y2="{yy}" class="wire"/>')
                else:
                    svg.append(f'<line x1="{left_contact_end}" y1="{yy}" x2="{right_contact_start}" y2="{yy}" class="wire"/>')
                    svg.append(f'<line x1="{right_contact_start}" y1="{yy}" x2="{right_contact_end}" y2="{yy}" class="wire"/>')
                wire_left = right_contact_end
            if bulbs_in_branch:
                for bid in bulbs_in_branch:
                    svg.append(bulb_svg((wire_left + node_r) // 2, yy, bid))
                    centers[bid] = ((wire_left + node_r) // 2, yy)
            else:
                svg.append(f'<line x1="{wire_left}" y1="{yy}" x2="{node_r}" y2="{yy}" class="wire"/>')
        if series_switch_active:
            switch_start = node_r + 60
            svg.append(f'<line x1="{node_r}" y1="{y_mid}" x2="{switch_start}" y2="{y_mid}" class="wire"/>')
            contact = 20
            gap = 16
            left_contact_end = switch_start + contact
            right_contact_start = left_contact_end + gap
            right_contact_end = right_contact_start + contact
            svg.append(f'<line x1="{switch_start}" y1="{y_mid}" x2="{left_contact_end}" y2="{y_mid}" class="wire"/>')
            if series_switch_open:
                svg.append(f'<line x1="{left_contact_end}" y1="{y_mid}" x2="{left_contact_end+10}" y2="{y_mid-16}" class="wire"/>')
                svg.append(f'<line x1="{right_contact_start}" y1="{y_mid}" x2="{right_contact_end}" y2="{y_mid}" class="wire"/>')
            else:
                svg.append(f'<line x1="{left_contact_end}" y1="{y_mid}" x2="{right_contact_start}" y2="{y_mid}" class="wire"/>')
                svg.append(f'<line x1="{right_contact_start}" y1="{y_mid}" x2="{right_contact_end}" y2="{y_mid}" class="wire"/>')
            centers["switch"] = (left_contact_end, y_mid)
            svg.append(f'<line x1="{right_contact_end}" y1="{y_mid}" x2="{main_line_end}" y2="{y_mid}" class="wire"/>')
        else:
            svg.append(f'<line x1="{node_r}" y1="{y_mid}" x2="{main_line_end}" y2="{y_mid}" class="wire"/>')

    svg.append('</svg>')
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, 'w', encoding='utf-8') as f:
        f.write('\n'.join(svg))
    return out_path
