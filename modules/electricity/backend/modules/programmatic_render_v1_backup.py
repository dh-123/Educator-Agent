"""
程序化反事实 GIF 渲染器 v2（Programmatic Counterfactual Renderer）
==================================================================

在电路图灯泡位置绘制直观的亮度可视化：
  - 实心发光圆盘（大小 + 不透明度 ∝ 功率）
  - 辐射光线（仅亮灯有，根数 ∝ 功率）
  - 紧凑内层光晕（聚焦在灯泡上）
  - 文字标注（"↑变亮" / "↓变暗" / "× 烧毁" 等）

不依赖 SD / GPU，秒级完成，零文字腐蚀，每个灯泡独立控制。

配置格式（option.bulb_effects）：
    {"id": "A", "color": [255,220,60], "intensity": 0.9, "label": "↑变亮"}

intensity: 0=灭, 0.3=暗, 0.7=正常, 0.9+=强亮
"""

import math
import os

import imageio
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont


# ========== 预定义颜色方案 ==========
COLOR_BRIGHT_YELLOW = [255, 220, 60]
COLOR_WARM_ORANGE = [255, 160, 40]
COLOR_DIM_RED = [255, 80, 30]
COLOR_OFF = [100, 80, 60]
COLOR_FIRE = [255, 60, 0]
COLOR_SMOKE = [80, 80, 80]


def _get_font(size=16):
    """尝试加载中文字体，失败则用默认字体。"""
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


def _draw_bulb_effect(draw, cx, cy, radius, color, intensity, anim_phase,
                      label=None, font=None):
    """
    在 draw 上绘制单个灯泡的亮度效果。

    - intensity 决定圆盘大小、颜色深浅、光线数量
    - anim_phase ∈ [0, 1] 控制动画（光线旋转 + 脉动）
    """
    if intensity < 0.01:
        # 灭灯：画一个灰色 X
        r = radius * 0.5
        draw.line([(cx - r, cy - r), (cx + r, cy + r)], fill=(120, 120, 120), width=3)
        draw.line([(cx + r, cy - r), (cx - r, cy + r)], fill=(120, 120, 120), width=3)
        if label and font:
            draw.text((cx - 20, cy + radius + 5), label, fill=(120, 120, 120), font=font)
        return

    # 脉动系数：在 [0.8, 1.0] 之间呼吸
    pulse = 0.85 + 0.15 * math.sin(2 * math.pi * anim_phase)
    eff_intensity = intensity * pulse

    r_color = tuple(color)
    # 中心白色混合（越亮越白）
    white_mix = min(eff_intensity, 1.0) * 0.5
    center_color = tuple(int(c + (255 - c) * white_mix) for c in color)

    # ---- 1. 外层光晕（柔和光圈） ----
    glow_r = radius * (0.8 + eff_intensity * 1.2)
    for ring_i in range(3):
        ring_r = glow_r * (1.0 - ring_i * 0.25)
        alpha = int(eff_intensity * 60 * (1.0 - ring_i * 0.3))
        glow_color = (*r_color, alpha)
        bbox = [cx - ring_r, cy - ring_r, cx + ring_r, cy + ring_r]
        draw.ellipse(bbox, fill=glow_color)

    # ---- 2. 辐射光线（亮灯标志性特征） ----
    if eff_intensity > 0.3:
        n_rays = int(4 + eff_intensity * 8)  # 4~12 根
        ray_len = radius * (0.6 + eff_intensity * 1.0)
        ray_inner = radius * 0.6
        rotation = anim_phase * math.pi * 0.3  # 缓慢旋转
        ray_alpha = int(min(eff_intensity * 1.5, 1.0) * 200)
        ray_color = (*r_color, ray_alpha)
        ray_width = max(2, int(eff_intensity * 4))

        for j in range(n_rays):
            angle = rotation + j * (2 * math.pi / n_rays)
            x_inner = cx + ray_inner * math.cos(angle)
            y_inner = cy + ray_inner * math.sin(angle)
            x_outer = cx + ray_len * math.cos(angle)
            y_outer = cy + ray_len * math.sin(angle)
            draw.line([(x_inner, y_inner), (x_outer, y_outer)],
                      fill=ray_color, width=ray_width)

    # ---- 3. 实心发光圆盘 ----
    disc_r = radius * (0.3 + eff_intensity * 0.4)
    disc_alpha = int(min(eff_intensity * 1.3, 1.0) * 220)
    disc_color = (*center_color, disc_alpha)
    draw.ellipse([cx - disc_r, cy - disc_r, cx + disc_r, cy + disc_r],
                 fill=disc_color)

    # ---- 4. 中心高光点 ----
    if eff_intensity > 0.5:
        dot_r = disc_r * 0.35
        dot_alpha = int(min(eff_intensity, 1.0) * 255)
        draw.ellipse([cx - dot_r, cy - dot_r, cx + dot_r, cy + dot_r],
                     fill=(255, 255, 255, dot_alpha))

    # ---- 5. 标注文字 ----
    if label and font:
        # 根据亮度选文字颜色
        if eff_intensity > 0.6:
            txt_color = (200, 60, 0, 230)     # 红色 = 变亮
        elif eff_intensity < 0.35:
            txt_color = (0, 80, 200, 230)     # 蓝色 = 变暗
        else:
            txt_color = (80, 80, 80, 200)     # 灰色 = 不变

        # 文字背景底板（提高可读性）
        try:
            text_bbox = font.getbbox(label)
            tw = text_bbox[2] - text_bbox[0]
            th = text_bbox[3] - text_bbox[1]
        except Exception:
            tw, th = len(label) * 10, 16
        tx = cx - tw / 2
        ty = cy + radius + 8
        draw.rectangle([tx - 3, ty - 2, tx + tw + 3, ty + th + 2],
                       fill=(255, 255, 255, 180))
        draw.text((tx, ty), label, fill=txt_color, font=font)


def _render_frame(base_img, bboxes_map, effects, anim_phase, font):
    """渲染单帧：在 RGBA canvas 上叠加所有灯泡效果。"""
    canvas = base_img.convert("RGBA")
    overlay = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    for eff in effects:
        bid = eff["id"]
        if bid not in bboxes_map:
            continue
        bb = bboxes_map[bid]
        cx = (bb[0] + bb[2]) / 2
        cy = (bb[1] + bb[3]) / 2
        diag = math.sqrt((bb[2] - bb[0]) ** 2 + (bb[3] - bb[1]) ** 2)
        radius = diag * 0.8

        _draw_bulb_effect(
            draw, cx, cy, radius,
            color=eff.get("color", [255, 200, 50]),
            intensity=eff.get("intensity", 0.5),
            anim_phase=anim_phase,
            label=eff.get("label"),
            font=font,
        )

    canvas = Image.alpha_composite(canvas, overlay)
    return canvas.convert("RGB")


def render_programmatic_gif(
    image_path,
    bboxes_map,
    bulb_effects,
    output_path,
    n_frames=16,
    fps=10,
):
    """
    生成程序化反事实 GIF。

    Parameters
    ----------
    image_path : str
        原始电路图路径。
    bboxes_map : dict
        {bulb_id: [x1, y1, x2, y2]}，每个灯泡的位置。
    bulb_effects : list[dict]
        每个灯泡的效果，含 id/color/intensity/label。
    output_path : str
        输出 GIF 路径。
    n_frames : int
        帧数。
    fps : int
        帧率。
    """
    if not os.path.exists(image_path):
        raise FileNotFoundError(f"找不到电路图: {image_path}")

    base = Image.open(image_path).convert("RGB")
    font = _get_font(15)
    frames = []

    for i in range(n_frames):
        phase = i / n_frames  # 0 → ~1（不含 1，形成循环）
        frame = _render_frame(base, bboxes_map, bulb_effects, phase, font)
        frames.append(np.array(frame))

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    imageio.mimsave(output_path, frames, fps=fps, loop=0)
    print(f"✅ 程序化 GIF 已保存: {output_path}  ({n_frames} 帧, {fps} fps)")
    return output_path


if __name__ == "__main__":
    from pathlib import Path
    ROOT = Path(__file__).resolve().parent.parent

    test_img = str(ROOT / "data" / "test_c3.png")
    out = str(ROOT / "data" / "cache" / "test_programmatic.gif")

    bboxes = {
        "A": [505, 130, 575, 180],
        "B": [645, 170, 720, 220],
        "C": [645, 95, 720, 145],
    }

    effects = [
        {"id": "A", "color": COLOR_BRIGHT_YELLOW, "intensity": 0.95, "label": "↑变亮"},
        {"id": "B", "color": COLOR_DIM_RED, "intensity": 0.2, "label": "↓变暗"},
        {"id": "C", "color": COLOR_WARM_ORANGE, "intensity": 0.6, "label": "正常"},
    ]

    render_programmatic_gif(test_img, bboxes, effects, out)
