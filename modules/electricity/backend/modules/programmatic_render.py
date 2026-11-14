"""
程序化反事实 GIF 渲染器 v3（Physics-Driven Bloom Renderer）
===========================================================

核心改进相对 v2：
1. 物理量 → 颜色温度（Wien 位移近似）：功率 P_W 直接映射到色温
     0W      暗灰    （灭/烧毁）
     0.5-2W  暗红   （勉强亮）
     2-4W    暖橙
     4-7W    黄白
     7W+     白
2. 多层高斯 bloom（4 层 σ 比例叠加）模拟真实光晕
3. HDR 加法混合（线性空间累加再 clip 到 255），自然产生"过曝白核"
4. 帧间柔和呼吸 + 缓速旋转的星芒光线
5. 物理直连：effects_from_physics(simulate_result, bulbs) 自动派生 effects

向后兼容旧 API：
    render_programmatic_gif(image_path, bboxes_map, bulb_effects, output_path, ...)

新 API：
    effects_from_physics(physics_result, bulbs, P_ref=6.0)
    render_programmatic_gif(...)   # 同上
"""

import math
import os

import imageio
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont


# ========== 字体加载 ==========

def _get_font(size=15):
    """尝试加载系统字体；中文 fallback。"""
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    ]
    for fp in candidates:
        if os.path.exists(fp):
            try:
                return ImageFont.truetype(fp, size)
            except Exception:
                continue
    return ImageFont.load_default()


# ========== 物理 → 视觉参数（确定性映射） ==========

def power_to_color_intensity(P_W, P_ref=6.0):
    """把灯泡功率（瓦特）映射到 (color_rgb, intensity_0_1, kind)。

    P_ref 是"正常工作功率"，q29 默认 6W（题目里满载 6.4W）。
    映射是连续的，确保功率细微变化能在视觉上区分出来。
    """
    if P_W is None or P_W <= 0.02:
        return (90, 90, 90), 0.0, "off"

    norm = min(P_W / P_ref, 1.5)   # 允许 1.5 倍过曝

    # 分段色温映射：红 → 橙 → 黄 → 黄白 → 白
    if norm < 0.20:        # 0..1.2W  暗红
        t = norm / 0.20
        r, g, b = 255, int(60 + 70 * t), int(20 + 30 * t)
    elif norm < 0.45:      # 1.2..2.7W  橙
        t = (norm - 0.20) / 0.25
        r, g, b = 255, int(130 + 60 * t), int(50 + 30 * t)
    elif norm < 0.75:      # 2.7..4.5W  橙黄
        t = (norm - 0.45) / 0.30
        r, g, b = 255, int(190 + 35 * t), int(80 + 50 * t)
    elif norm < 1.10:      # 4.5..6.6W  黄白
        t = (norm - 0.75) / 0.35
        r, g, b = 255, int(225 + 20 * t), int(130 + 80 * t)
    else:                  # >6.6W  几乎纯白
        t = min((norm - 1.10) / 0.40, 1.0)
        r, g, b = 255, int(245 + 10 * t), int(210 + 45 * t)

    # 感知亮度按 sqrt(norm) 缩放，进一步收紧上限，仅做轻度光晕
    intensity = min(math.sqrt(norm) * 0.6, 0.8)

    if intensity < 0.18:
        kind = "dim"
    elif intensity < 0.6:
        kind = "normal"
    else:
        kind = "bright"
    return (r, g, b), intensity, kind


def effects_from_physics(physics_result, bulbs, P_ref=6.0, labels=None):
    """从 physics_engine.simulate() 的输出派生 bulb_effects。

    Parameters
    ----------
    physics_result : dict
        simulate() 返回值，含 elements["R_<id>"]["power"]
    bulbs : list[dict]
        题目里 bulbs 段，每项至少包含 {"id": "A"}
    labels : dict[str, str], optional
        {bulb_id: 文本标签}，会盖在灯泡下方
    """
    effects = []
    for b in bulbs:
        bid = b["id"]
        key = f"R_{bid}"
        P = physics_result.get("elements", {}).get(key, {}).get("power", 0.0)
        color, intensity, kind = power_to_color_intensity(P, P_ref=P_ref)
        label = (labels or {}).get(bid, f"{bid}: {P:.2f}W")
        effects.append({
            "id": bid,
            "color": list(color),
            "intensity": intensity,
            "label": label,
            "power_W": round(P, 3),
            "kind": kind,
        })
    return effects


# ========== 核心渲染：bbox 内切圆 contained tint + 底部状态面板 ==========

def _grad_mag_gray(sub_rgb):
    """简易边缘强度（灰度Sobel），返回 0..1。用于约束溢光不跨越硬边。"""
    if sub_rgb.dtype != np.float32:
        arr = sub_rgb.astype(np.float32)
    else:
        arr = sub_rgb
    # 灰度
    g = 0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2]
    # Sobel 近似（手工卷积，边界镜像）
    kx = np.array([[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]], dtype=np.float32)
    ky = np.array([[-1, -2, -1], [0, 0, 0], [1, 2, 1]], dtype=np.float32)
    pad = ((1, 1), (1, 1))
    gp = np.pad(g, pad, mode="edge")
    Gx = (
        kx[0, 0] * gp[:-2, :-2] + kx[0, 1] * gp[:-2, 1:-1] + kx[0, 2] * gp[:-2, 2:]
        + kx[1, 0] * gp[1:-1, :-2] + kx[1, 1] * gp[1:-1, 1:-1] + kx[1, 2] * gp[1:-1, 2:]
        + kx[2, 0] * gp[2:, :-2] + kx[2, 1] * gp[2:, 1:-1] + kx[2, 2] * gp[2:, 2:]
    )
    Gy = (
        ky[0, 0] * gp[:-2, :-2] + ky[0, 1] * gp[:-2, 1:-1] + ky[0, 2] * gp[:-2, 2:]
        + ky[1, 0] * gp[1:-1, :-2] + ky[1, 1] * gp[1:-1, 1:-1] + ky[1, 2] * gp[1:-1, 2:]
        + ky[2, 0] * gp[2:, :-2] + ky[2, 1] * gp[2:, 1:-1] + ky[2, 2] * gp[2:, 2:]
    )
    mag = np.sqrt(Gx * Gx + Gy * Gy)
    # 归一化到 0..1，鲁棒分位规避极端值
    m_hi = np.percentile(mag, 98) + 1e-6
    return np.clip(mag / m_hi, 0.0, 1.0).astype(np.float32)


def _apply_contained_tint(rgb_float, bb, color, intensity, pulse):
    """v4：在 bbox 内切圆内进行多尺度 HDR bloom + 伽马校正，并用边缘门控抑制溢光。

    - 多尺度：三层高斯叠加（近核/中圈/远晕）
    - Gamma 线性域相加：避免发灰
    - 边缘门控：基于灰度梯度，降低跨线条/文字的溢光
    """
    x1, y1, x2, y2 = int(bb[0]), int(bb[1]), int(bb[2]), int(bb[3])
    H, W = rgb_float.shape[:2]
    x1, y1 = max(0, x1), max(0, y1)
    x2, y2 = min(W, x2), min(H, y2)
    if x2 <= x1 or y2 <= y1:
        return rgb_float

    sub = rgb_float[y1:y2, x1:x2]
    h, w = sub.shape[:2]
    local_cx = (w - 1) / 2.0
    local_cy = (h - 1) / 2.0
    Y, X = np.ogrid[:h, :w]
    dist = np.sqrt((X - local_cx) ** 2 + (Y - local_cy) ** 2)

    radius = max(2.0, min(w, h) / 2.0 - 1)
    # 多尺度半径比例（更紧，进一步减少溢光范围）
    sigmas = np.array([0.25, 0.45, 0.70], dtype=np.float32) * (radius * 0.70)
    weights = np.array([0.62, 0.28, 0.10], dtype=np.float32)
    weights = weights / np.sum(weights)

    # 严格圆形 mask（抗锯齿边缘）
    edge_circle = np.clip(radius + 0.5 - dist, 0, 1)

    # 边缘门控（0..1，小=强边，大=弱边）
    edge_mag = _grad_mag_gray(sub)  # 0..1，越大越可能是硬边
    gate = 1.0 - np.clip(edge_mag * 1.2, 0.0, 1.0)  # 抑制强边
    gate = 0.6 + 0.4 * gate                       # 保留最低 0.6，不至于全灭

    # 生成多尺度衰减并叠加
    falloff = np.zeros_like(edge_mag, dtype=np.float32)
    for s, wgt in zip(sigmas, weights):
        g = np.exp(-(dist ** 2) / (2.0 * (s ** 2)))
        falloff += wgt * g
    # 归一化并调制
    falloff = falloff * edge_circle
    falloff = falloff * gate
    # 降低强度系数，收紧整体亮度
    falloff = falloff * float(intensity) * float(pulse) * 0.5
    falloff = np.clip(falloff, 0.0, 0.9)

    # 线性域混合（简单 sRGB 近似）
    gamma = 2.2
    sub_lin = np.clip(sub / 255.0, 0.0, 1.0) ** gamma
    col_lin = (np.array(color, dtype=np.float32) / 255.0) ** gamma
    # 更低混合权重，尽量保留原图结构
    a = (falloff * 0.55)[..., None]  # 控制强度
    out_lin = sub_lin * (1 - a) + col_lin[None, None, :] * a
    out = np.clip(out_lin ** (1.0 / gamma), 0.0, 1.0) * 255.0

    # 去掉星芒叠加，减少额外干扰

    rgb_float[y1:y2, x1:x2] = np.clip(out, 0, 255)
    return rgb_float


def _draw_burned_mark(draw, bb, intensity_pulse=1.0):
    """灯泡损毁标记：bbox 内的红色 X，留在 bbox 内不溢出。"""
    x1, y1, x2, y2 = bb
    cx = (x1 + x2) / 2
    cy = (y1 + y2) / 2
    r = min(x2 - x1, y2 - y1) * 0.32
    w = max(2, int(3 * intensity_pulse))
    col = (210, 50, 40, 235)
    draw.line([(cx - r, cy - r), (cx + r, cy + r)], fill=col, width=w)
    draw.line([(cx + r, cy - r), (cx - r, cy + r)], fill=col, width=w)


# ---------- 底部状态面板 ----------

PANEL_HEIGHT = 92
PANEL_BG = (248, 249, 251)
PANEL_LINE = (210, 214, 220)
PANEL_TEXT_DARK = (38, 50, 56)
PANEL_TEXT_DIM = (110, 118, 128)


def _draw_status_panel(canvas_pil, effects, font, font_small):
    """把状态面板拼接到原图下方，电路图本身不被覆盖。"""
    W, H = canvas_pil.size
    new_canvas = Image.new("RGB", (W, H + PANEL_HEIGHT), PANEL_BG)
    new_canvas.paste(canvas_pil, (0, 0))

    draw = ImageDraw.Draw(new_canvas, "RGBA")
    # 顶部分隔线
    draw.line([(0, H), (W, H)], fill=PANEL_LINE, width=1)

    # 标题
    title = "Bulb states  (after switch closed)"
    draw.text((16, H + 8), title, fill=PANEL_TEXT_DARK, font=font)

    # 每个灯泡一卡片，水平排列
    n = max(1, len(effects))
    margin_l, margin_r = 16, 16
    avail = W - margin_l - margin_r
    cell_w = avail / n
    card_top = H + 32
    card_h = PANEL_HEIGHT - 36

    for i, eff in enumerate(effects):
        cx = margin_l + i * cell_w
        bid = eff.get("id", "?")
        intensity = float(eff.get("intensity", 0.5))
        color = tuple(eff.get("color", [255, 200, 80]))[:3]
        label = eff.get("label", bid)
        power_W = eff.get("power_W")
        kind = eff.get("kind") or ("off" if intensity < 0.05 else "normal")

        # 色块（圆点）
        dot_r = 9
        dot_cx = cx + 10
        dot_cy = card_top + 12
        if kind == "off" or intensity < 0.05:
            fill_dot = (180, 180, 180)
        else:
            fill_dot = color
        draw.ellipse([dot_cx - dot_r, dot_cy - dot_r, dot_cx + dot_r, dot_cy + dot_r],
                     fill=fill_dot, outline=(80, 80, 90), width=1)

        # 主标签（如 "A brighter 6.4W"）
        draw.text((cx + 28, card_top + 4), label,
                  fill=PANEL_TEXT_DARK, font=font)

        # 亮度条：6 格，按 intensity/1.2 等分填充（允许过曝段染白）
        bar_x = cx + 28
        bar_y = card_top + 30
        cell_n = 6
        cell_w_bar = 14
        cell_h_bar = 9
        gap = 3
        fill_n = int(round(np.clip(intensity / 1.2, 0, 1) * cell_n))
        for j in range(cell_n):
            bx = bar_x + j * (cell_w_bar + gap)
            if j < fill_n:
                # 过曝（>5）格染白色
                if intensity > 1.0 and j >= cell_n - 1:
                    c = (255, 255, 255)
                else:
                    c = color
                draw.rounded_rectangle([bx, bar_y, bx + cell_w_bar, bar_y + cell_h_bar],
                                       radius=2, fill=c, outline=(150, 150, 155))
            else:
                draw.rounded_rectangle([bx, bar_y, bx + cell_w_bar, bar_y + cell_h_bar],
                                       radius=2, fill=(230, 232, 235),
                                       outline=(200, 200, 205))

        # 功率小字（右下）
        if power_W is not None:
            pwr_txt = f"{power_W:.1f} W"
            draw.text((bar_x + cell_n * (cell_w_bar + gap) + 4, bar_y - 2),
                      pwr_txt, fill=PANEL_TEXT_DIM, font=font_small)

    return new_canvas


# ========== 单帧渲染 ==========

def _render_core_schematic(base_img_arr, effects, bboxes_map, anim_phase):
    """只渲染电路图主体（contained tint + 烧毁 X），不带底部面板。
    供单图模式和对比模式共用。"""
    rgb = base_img_arr.astype(np.float32).copy()
    pulse = 0.92 + 0.08 * math.sin(2 * math.pi * anim_phase)

    for eff in effects:
        if eff["id"] not in bboxes_map:
            continue
        intensity = float(eff.get("intensity", 0))
        if intensity < 0.05:
            continue
        _apply_contained_tint(
            rgb, bboxes_map[eff["id"]],
            eff.get("color", [255, 200, 80]),
            intensity, pulse,
        )

    rgb = np.clip(rgb, 0, 255).astype(np.uint8)
    canvas = Image.fromarray(rgb).convert("RGBA")

    overlay = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    for eff in effects:
        if eff["id"] not in bboxes_map:
            continue
        if float(eff.get("intensity", 0)) >= 0.05:
            continue
        _draw_burned_mark(draw, bboxes_map[eff["id"]], intensity_pulse=pulse)
    canvas = Image.alpha_composite(canvas, overlay).convert("RGB")
    return canvas


def _render_frame_numpy(base_img_arr, effects, bboxes_map, font, font_small, anim_phase):
    """单图模式：电路图主体 + 底部状态面板。"""
    canvas = _render_core_schematic(base_img_arr, effects, bboxes_map, anim_phase)
    canvas = _draw_status_panel(canvas, effects, font, font_small)
    return canvas


# ========== 对比模式：错答 vs 真实物理 ==========

def render_comparison_gif(
    image_path,
    bboxes_map,
    claimed_effects,
    real_effects,
    output_path,
    n_frames=12,
    fps=8,
    left_title="Your prediction",
    right_title="Actual physics",
):
    """左右双联：左 = 学生的错误认知，右 = 真实物理。

    电路图本体仍然每边各画一份（bbox 内 tint），下方各带状态面板。
    顶部红/绿标题条，中间大红圆 X 提醒"差异"。
    """
    if not os.path.exists(image_path):
        raise FileNotFoundError(f"找不到电路图: {image_path}")

    base = Image.open(image_path).convert("RGB")
    base_arr = np.array(base)
    H, W = base_arr.shape[:2]
    font = _get_font(15)
    font_title = _get_font(17)
    font_small = _get_font(12)

    SEP_W = 28
    TITLE_H = 32
    BG = (252, 252, 253)
    LEFT_BG = (255, 236, 233)
    RIGHT_BG = (228, 246, 232)
    LEFT_FG = (175, 35, 40)
    RIGHT_FG = (25, 115, 55)

    frames = []
    for i in range(n_frames):
        phase = i / n_frames

        left_circ = _render_core_schematic(base_arr, claimed_effects, bboxes_map, phase)
        right_circ = _render_core_schematic(base_arr, real_effects, bboxes_map, phase)

        left_full = _draw_status_panel(left_circ, claimed_effects, font, font_small)
        right_full = _draw_status_panel(right_circ, real_effects, font, font_small)

        full_h = left_full.size[1]
        out_W = W * 2 + SEP_W
        out_H = TITLE_H + full_h
        canvas = Image.new("RGB", (out_W, out_H), BG)
        draw = ImageDraw.Draw(canvas, "RGBA")

        # 标题栏
        draw.rectangle([0, 0, W, TITLE_H], fill=LEFT_BG)
        draw.text((12, 7), "[X] " + left_title, fill=LEFT_FG, font=font_title)
        draw.rectangle([W + SEP_W, 0, out_W, TITLE_H], fill=RIGHT_BG)
        draw.text((W + SEP_W + 12, 7), "[OK] " + right_title,
                  fill=RIGHT_FG, font=font_title)
        # 标题分隔下边线
        draw.line([(0, TITLE_H), (out_W, TITLE_H)],
                  fill=(210, 214, 220), width=1)

        # 中间分隔条
        draw.rectangle([W, 0, W + SEP_W, out_H], fill=(240, 241, 244))
        draw.line([(W, 0), (W, out_H)], fill=(210, 214, 220), width=1)
        draw.line([(W + SEP_W - 1, 0), (W + SEP_W - 1, out_H)],
                  fill=(210, 214, 220), width=1)

        # 粘贴左右
        canvas.paste(left_full, (0, TITLE_H))
        canvas.paste(right_full, (W + SEP_W, TITLE_H))

        # 中央大红 X 圈
        sep_cx = W + SEP_W // 2
        sep_cy = TITLE_H + H // 2
        draw.ellipse([sep_cx - 16, sep_cy - 16, sep_cx + 16, sep_cy + 16],
                     fill=(200, 40, 45), outline=(255, 255, 255), width=2)
        draw.line([(sep_cx - 7, sep_cy - 7), (sep_cx + 7, sep_cy + 7)],
                  fill=(255, 255, 255), width=3)
        draw.line([(sep_cx + 7, sep_cy - 7), (sep_cx - 7, sep_cy + 7)],
                  fill=(255, 255, 255), width=3)

        frames.append(np.array(canvas))

    os.makedirs(os.path.dirname(output_path) or ".", exist_ok=True)
    imageio.mimsave(output_path, frames, fps=fps, loop=0)
    print(f"✅ 对比 GIF 已保存: {output_path}  ({n_frames} 帧, {fps} fps)")
    return output_path


# ========== 公共 API ==========

def render_programmatic_gif(
    image_path,
    bboxes_map,
    bulb_effects,
    output_path,
    n_frames=16,
    fps=10,
):
    """生成程序化反事实 GIF。API 与 v2 保持兼容。

    bulb_effects 每项支持：
      id (必填), color [r,g,b], intensity 0..1.2, label,
      kind ("bright"/"normal"/"dim"/"off"), power_W (可选，仅展示)
    """
    if not os.path.exists(image_path):
        raise FileNotFoundError(f"找不到电路图: {image_path}")

    base = Image.open(image_path).convert("RGB")
    base_arr = np.array(base)
    font = _get_font(15)
    font_small = _get_font(12)
    frames = []
    for i in range(n_frames):
        phase = i / n_frames
        frame = _render_frame_numpy(base_arr, bulb_effects, bboxes_map,
                                    font, font_small, phase)
        frames.append(np.array(frame))

    os.makedirs(os.path.dirname(output_path) or ".", exist_ok=True)
    imageio.mimsave(output_path, frames, fps=fps, loop=0)
    print(f"✅ 程序化 GIF v3 已保存: {output_path}  ({n_frames} 帧, {fps} fps)")
    return output_path


def render_programmatic_frame(
    image_path,
    bboxes_map,
    bulb_effects,
    output_path,
):
    """生成单帧程序化高对比图（PNG），用于扩散风格化底图。"""
    if not os.path.exists(image_path):
        raise FileNotFoundError(f"找不到电路图: {image_path}")

    base = Image.open(image_path).convert("RGB")
    base_arr = np.array(base)
    font = _get_font(15)
    font_small = _get_font(12)
    frame = _render_frame_numpy(base_arr, bulb_effects, bboxes_map, font, font_small, phase=0.0)
    os.makedirs(os.path.dirname(output_path) or ".", exist_ok=True)
    frame.save(output_path, format="PNG")
    return output_path


def render_physics_driven_gif(
    image_path,
    bboxes_map,
    physics_result,
    bulbs,
    output_path,
    P_ref=6.0,
    labels=None,
    n_frames=16,
    fps=10,
):
    """直接从 physics_engine.simulate() 结果驱动渲染。

    P_ref: 用来归一化色温的"参考功率"，默认 6W。
    labels: {bulb_id: 自定义标签}，None=自动写 "<id>: <P>W"。
    """
    effects = effects_from_physics(physics_result, bulbs, P_ref=P_ref, labels=labels)
    print(f"📐 物理派生效果: {[(e['id'], e['power_W'], e['kind']) for e in effects]}")
    return render_programmatic_gif(
        image_path, bboxes_map, effects, output_path,
        n_frames=n_frames, fps=fps,
    )


# ========== 自测 ==========

if __name__ == "__main__":
    from pathlib import Path
    ROOT = Path(__file__).resolve().parent.parent

    test_img = str(ROOT / "data" / "test_c3.png")
    bboxes = {
        "A": [505, 130, 575, 180],
        "B": [645, 170, 720, 220],
        "C": [645, 95, 720, 145],
    }

    # ---- 测试 1：手动 effects（旧 API）----
    effects = [
        {"id": "A", "color": [255, 225, 80], "intensity": 1.05,
         "label": "A: 6.4W  brighter", "kind": "bright"},
        {"id": "B", "color": [255, 130, 50], "intensity": 0.35,
         "label": "B: 1.6W  dimmer", "kind": "dim"},
        {"id": "C", "color": [255, 180, 70], "intensity": 0.55,
         "label": "C: 1.6W  ON", "kind": "normal"},
    ]
    out1 = str(ROOT / "data" / "cache" / "test_prog_v3_manual.gif")
    render_programmatic_gif(test_img, bboxes, effects, out1, n_frames=12, fps=8)

    # ---- 测试 2：物理直驱（新 API）----
    from physics_engine import simulate, QUESTION_LIBRARY
    r = simulate(QUESTION_LIBRARY["q29"], overrides={"S": True})
    bulbs = [{"id": "A"}, {"id": "B"}, {"id": "C"}]
    out2 = str(ROOT / "data" / "cache" / "test_prog_v3_physics.gif")
    render_physics_driven_gif(
        test_img, bboxes, r, bulbs, out2,
        labels={"A": "A: brighter", "B": "B: dimmer", "C": "C: ON"},
        n_frames=12, fps=8,
    )
    print("\n🎉 v3 测试完成，对比文件已生成在 data/cache/")
