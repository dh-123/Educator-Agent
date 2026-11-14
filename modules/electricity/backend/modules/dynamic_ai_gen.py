"""
反事实视觉生成器 v2（Counterfactual Visual Feedback）
=====================================================

优化设计：
1. 逐灯泡独立 Inpaint：每个灯泡用独立 prompt 和 mask 单独生成，确保亮/暗精确控制。
2. Mask 羽化：高斯模糊 mask 边缘，消除重绘区和原图的硬接缝。
3. Alpha 合成：仅灯泡区域使用 SD 输出，导线/文字 100% 保留原图。
4. 低 strength (0.40-0.55)：保持电路图原始风格，只改变灯泡区域光效。
5. 脉动呼吸帧：固定 seed + sin 波 strength 变化，帧间风格一致。
"""

import os
import math
import cv2
import numpy as np
import torch
import imageio
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageEnhance
from diffusers import (
    StableDiffusionControlNetInpaintPipeline,
    ControlNetModel,
    UniPCMultistepScheduler,
)

# ---------- Pipeline 单例 ----------
_PIPE = None


def get_pipeline():
    global _PIPE
    if _PIPE is not None:
        return _PIPE
    print("⏳ 加载 ControlNet + SD Inpaint Pipeline（首次约需 30–60s）...")
    controlnet = ControlNetModel.from_pretrained(
        "lllyasviel/sd-controlnet-canny", torch_dtype=torch.float16
    )
    pipe = StableDiffusionControlNetInpaintPipeline.from_pretrained(
        "runwayml/stable-diffusion-v1-5",
        controlnet=controlnet,
        torch_dtype=torch.float16,
    )
    pipe.scheduler = UniPCMultistepScheduler.from_config(pipe.scheduler.config)
    pipe.to("cuda")
    _PIPE = pipe
    print("✅ Pipeline 就绪。")
    return _PIPE


# ---------- 辅助工具 ----------

def _feathered_mask(size, bbox, feather_radius=12, shrink_factor=0.85):
    """
    构造单个灯泡的 mask：
    - 灯泡圆圈内部（缩小版）：255（完全用 SD 输出）
    - 灯泡圆圈边界：逐渐从 255 衰减到 0（自然过渡）
    - 灯泡圆圈外部：0（完全用原图）
    
    shrink_factor 控制 mask 的大小（相对于原 bbox）：
    - 0.85：mask 覆盖灯泡圆圈的 85%，边缘 15% 会被硬边界裁剪
    - 0.90：mask 覆盖灯泡圆圈的 90%，边缘 10% 会被硬边界裁剪
    - 1.0：mask 覆盖整个灯泡圆圈（原始行为）
    """
    mask = Image.new("L", size, 0)
    draw = ImageDraw.Draw(mask)
    
    # 缩小 bbox：只在灯泡圆圈的中心部分绘制 mask
    x1, y1, x2, y2 = bbox
    cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
    r = ((x2 - x1) + (y2 - y1)) / 4  # 原始半径
    
    # 缩小后的 bbox
    r_shrunk = r * shrink_factor
    shrunk_bbox = (cx - r_shrunk, cy - r_shrunk, cx + r_shrunk, cy + r_shrunk)
    
    # 用椭圆而非矩形，匹配灯泡形状
    draw.ellipse(shrunk_bbox, fill=255)
    
    # 关键：用高斯模糊创建梯度效果
    # feather_radius 控制过渡的宽度
    mask = mask.filter(ImageFilter.GaussianBlur(radius=feather_radius))
    
    return mask


def _combined_feathered_mask(size, bboxes, feather_radius=12):
    """合并多个灯泡的羽化 mask。"""
    combined = Image.new("L", size, 0)
    for bb in bboxes:
        single = _feathered_mask(size, bb, feather_radius)
        combined = Image.composite(single, combined, single)
    return combined


def _canny_control(img, low=80, high=200):
    """ControlNet Canny 控制图，调高阈值更精确锁住电路线条。"""
    arr = np.array(img)
    if len(arr.shape) == 3:
        gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)
    else:
        gray = arr
    edges = cv2.Canny(gray, low, high)
    edges = np.stack([edges] * 3, axis=-1)
    return Image.fromarray(edges)


def _alpha_composite_region(orig, generated, mask):
    """
    用硬边界 mask 做强制裁剪合成：mask 白色区域用 generated，黑色区域保留 orig。
    关键：使用硬边界（二值）mask 而不是梯度 mask，以完全阻止光晕溢出。
    自动将 generated resize 回 orig 尺寸（SD 可能改变分辨率）。
    """
    # SD pipeline 可能输出不同尺寸，统一 resize 回原图大小
    if generated.size != orig.size:
        generated = generated.resize(orig.size, Image.LANCZOS)
    if mask.size != orig.size:
        # 用 NEAREST 保持硬边界，避免颜色溢出
        mask = mask.resize(orig.size, Image.NEAREST)

    orig_arr = np.array(orig).astype(np.float32)
    gen_arr = np.array(generated).astype(np.float32)
    mask_arr = np.array(mask).astype(np.uint8)
    
    # 关键改进：使用硬边界（二值）mask，而不是梯度 mask
    # 这样可以完全阻止 SD 生成的光晕溢出到 mask 外
    # mask > 127 的地方用 generated，否则用 orig
    mask_binary = (mask_arr > 127).astype(np.float32)
    mask_binary = mask_binary[:, :, np.newaxis]  # (H, W, 1)
    
    # 硬边界合成：完全二值，无梯度过渡
    blended = orig_arr * (1 - mask_binary) + gen_arr * mask_binary
    
    return Image.fromarray(np.clip(blended, 0, 255).astype(np.uint8))


def _expand_bbox(bbox, expand_px=20, img_size=None):
    """扩大 bbox 给光晕留出空间。"""
    x1, y1, x2, y2 = bbox
    x1 = max(0, x1 - expand_px)
    y1 = max(0, y1 - expand_px)
    x2 = x2 + expand_px
    y2 = y2 + expand_px
    if img_size:
        x2 = min(img_size[0], x2)
        y2 = min(img_size[1], y2)
    return [x1, y1, x2, y2]


def _segmented_bulb_inner_mask(img: Image.Image, bbox, inner_margin_px=3):
    W, H = img.size
    x1, y1, x2, y2 = [int(v) for v in bbox]
    x1 = max(0, x1)
    y1 = max(0, y1)
    x2 = min(W, x2)
    y2 = min(H, y2)
    roi = img.crop((x1, y1, x2, y2)).convert("RGB")
    roi_np = np.array(roi)
    if roi_np.size == 0:
        return _feathered_mask(img.size, bbox, feather_radius=0, shrink_factor=0.90)
    gray = cv2.cvtColor(roi_np, cv2.COLOR_RGB2GRAY)
    gray = cv2.GaussianBlur(gray, (5, 5), 1.0)
    h, w = gray.shape
    min_r = max(4, int(0.20 * min(h, w)))
    max_r = int(0.70 * min(h, w))
    circles = cv2.HoughCircles(
        gray,
        cv2.HOUGH_GRADIENT,
        dp=1.2,
        minDist=min(h, w) // 2,
        param1=90,
        param2=16,
        minRadius=min_r,
        maxRadius=max_r,
    )
    mask = Image.new("L", img.size, 0)
    if circles is not None and len(circles[0]) > 0:
        c = circles[0][0]
        cx, cy, r = float(c[0]), float(c[1]), float(c[2])
        # Clamp expanded radius to inscribed circle to prevent spill
        r_max = (min(w, h) / 2.0) - 0.5
        r_in = int(max(1, min(r_max, round(r - inner_margin_px))))
        cx_g = x1 + cx
        cy_g = y1 + cy
        draw = ImageDraw.Draw(mask)
        draw.ellipse((cx_g - r_in, cy_g - r_in, cx_g + r_in, cy_g + r_in), fill=255)
        return mask
    # Fallback: inscribed circle within bbox, shrunk by inner_margin_px
    draw = ImageDraw.Draw(mask)
    w = max(1, x2 - x1)
    h = max(1, y2 - y1)
    cx_g = (x1 + x2) / 2.0
    cy_g = (y1 + y2) / 2.0
    r_max_fb = (min(w, h) / 2.0) - 0.5
    r_in = int(max(1, min(r_max_fb, round(min(w, h) / 2.0 - inner_margin_px))))
    draw.ellipse((cx_g - r_in, cy_g - r_in, cx_g + r_in, cy_g + r_in), fill=255)
    return mask


# ---------- 核心 API v2 ----------

NEGATIVE_PROMPT = (
    "text, letters, numbers, characters, words, caption, label, "
    "blurry, messy, distorted, broken wires, extra lines, "
    "complex background, dark, no light, unlit"
)


STATE_ALIASES = {
    "increase": "brighter",
    "increases": "brighter",
    "brighter": "brighter",
    "bright": "brighter",
    "dimmer": "dimmer",
    "dim": "dimmer",
    "decrease": "dimmer",
    "decreases": "dimmer",
    "same": "same",
    "unchanged": "same",
    "equal": "same",
    "on": "on",
    "off": "off",
    "light": "on",
    "dark": "off",
}


ALGO_REV = "ac_matchB_v11"

STATE_VISUAL_PRESETS = {
    "brighter": {
        "label": "brighter",
        "brightnessScale": 1.5,
        "glowRadius": 24,
        "opacity": 1.0,
        "color": (255, 214, 70),
        "mode": "light",
        "intensity": 0.92,
        "kind": "bright",
        "prompt_suffix": "bulb glows intensely with bright golden halo",
        "strength_hint": 0.68,
    },
    "dimmer": {
        "label": "dimmer",
        "brightnessScale": 0.55,
        "glowRadius": 10,
        "opacity": 0.7,
        "color": (80, 55, 30),
        "mode": "dark",
        "intensity": 0.28,
        "kind": "dim",
        "prompt_suffix": "bulb barely glowing with faint, low intensity halo",
        "strength_hint": 0.42,
    },
    "same": {
        "label": "same",
        "brightnessScale": 1.0,
        "glowRadius": 14,
        "opacity": 0.85,
        "color": (255, 190, 80),
        "mode": "light",
        "intensity": 0.58,
        "kind": "medium",
        "prompt_suffix": "bulb maintaining steady warm glow",
        "strength_hint": 0.55,
    },
    "on": {
        "label": "turns on",
        "brightnessScale": 1.2,
        "glowRadius": 18,
        "opacity": 0.9,
        "color": (255, 204, 90),
        "mode": "light",
        "intensity": 0.75,
        "kind": "medium",
        "prompt_suffix": "bulb turns on with moderate warm halo",
        "strength_hint": 0.60,
    },
    "off": {
        "label": "turns off",
        "brightnessScale": 0.2,
        "glowRadius": 4,
        "opacity": 0.4,
        "color": (40, 40, 45),
        "mode": "dark",
        "intensity": 0.05,
        "kind": "burnt",
        "prompt_suffix": "bulb glass darkened and unlit",
        "strength_hint": 0.30,
    },
}

DEFAULT_BASE_PROMPT = (
    "clean electrical schematic illustration, textbook style, crisp black ink lines"
)


def _canonical_state(value, default="same"):
    if value is None:
        return default
    v = str(value).strip().lower()
    canonical = STATE_ALIASES.get(v, v)
    return canonical if canonical in STATE_VISUAL_PRESETS else default


def _ensure_rgb(color):
    if isinstance(color, (list, tuple)) and len(color) == 3:
        return tuple(int(max(0, min(255, c))) for c in color)
    return (255, 200, 80)


def build_state_specs(target_state, bulb_geometries, base_prompt=None, default_state="same"):
    """将结构化亮度状态映射为渲染配置列表。

    Parameters
    ----------
    target_state : dict[str, str]
        例如 {"A": "brighter", "B": "dimmer"}
    bulb_geometries : list[dict]
        每个元素包含 {"id": "A", "bbox": [x1, y1, x2, y2]}
    base_prompt : str | None
        基础 prompt，默认用教材风格 schematic。
    default_state : str
        未给出时使用的状态。
    """

    specs = []
    mapping = target_state or {}
    prompt_base = base_prompt or DEFAULT_BASE_PROMPT

    for idx, bulb in enumerate(bulb_geometries or []):
        bulb_id = bulb.get("id") or bulb.get("label") or f"B{idx + 1}"
        bbox = bulb.get("bbox") or bulb.get("bounds")
        if not bbox:
            continue
        bbox = [int(round(v)) for v in bbox]
        state_key = _canonical_state(mapping.get(bulb_id, default_state), default_state)
        preset = STATE_VISUAL_PRESETS[state_key]
        local_prompt = f"{prompt_base}, {preset['prompt_suffix']}"
        spec = {
            "id": bulb_id,
            "bbox": bbox,
            "state": state_key,
            "prompt": local_prompt,
            "color": _ensure_rgb(preset["color"]),
            "intensity": float(preset["intensity"]),
            "kind": preset["kind"],
            "preset": preset,
            "visual": {
                "brightnessScale": preset["brightnessScale"],
                "glowRadius": preset["glowRadius"],
                "opacity": preset["opacity"],
            },
        }
        spec["bulb_prompt"] = {
            "bbox": bbox,
            "prompt": local_prompt,
            "strength": preset["strength_hint"],
            "intensity": float(preset["intensity"]),
            "color": _ensure_rgb(preset["color"]),
            "kind": preset["kind"],
            "state": state_key,
        }
        specs.append(spec)

    return specs


def _apply_visual_preset(canvas, spec):
    """在原图上以确定性方式叠加亮/暗光晕。"""

    preset = spec["preset"]
    bbox = spec["bbox"]
    x1, y1, x2, y2 = [int(v) for v in bbox]
    x1 = max(0, x1)
    y1 = max(0, y1)
    x2 = min(canvas.size[0], x2)
    y2 = min(canvas.size[1], y2)

    canvas_rgba = canvas.convert("RGBA")
    region = canvas_rgba.crop((x1, y1, x2, y2)).convert("RGB")
    enhancer = ImageEnhance.Brightness(region)
    if preset["mode"] == "light":
        level = 1.0 + 0.45 * (preset["brightnessScale"] - 1.0)
    else:
        level = 1.0 - 0.55 * (1.0 - min(preset["brightnessScale"], 1.0))
    level = max(0.2, min(2.0, level))
    region_enhanced = enhancer.enhance(level)
    region_rgba = region_enhanced.convert("RGBA")
    canvas_rgba.paste(region_rgba, (x1, y1))

    overlay = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    expand = int(preset["glowRadius"])
    expanded_box = [
        max(0, x1 - expand),
        max(0, y1 - expand),
        min(canvas.size[0], x2 + expand),
        min(canvas.size[1], y2 + expand),
    ]
    alpha_base = 165 if preset["mode"] == "light" else 130
    alpha = int(alpha_base * preset["opacity"] * max(0.35, preset["brightnessScale"]))
    alpha = max(0, min(255, alpha))
    fill_color = (*_ensure_rgb(preset["color"]), alpha)
    draw.ellipse(expanded_box, fill=fill_color)
    blur_radius = max(1.5, preset["glowRadius"] * 0.45)
    overlay = overlay.filter(ImageFilter.GaussianBlur(radius=blur_radius))

    composited = Image.alpha_composite(canvas_rgba, overlay)
    return composited.convert("RGB")


def _apply_visual_preset_masked(canvas, spec, inner_margin_px=2):
    preset = spec["preset"]
    bbox = spec["bbox"]
    canvas_rgba = canvas.convert("RGBA")
    overlay = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    alpha_base = 165 if preset["mode"] == "light" else 130
    inten = float(preset.get("intensity", 0.6))
    inten_scale = 0.8 + 0.6 * inten
    st = (spec.get("state") or "").lower()
    _id = (spec.get("id") or "").upper()
    dim_post_scale = 1.0
    if st in {"brighter", "on"}:
        inten_scale *= 1.20
    elif st in {"dimmer", "off"}:
        # Make dimmer follow the light-style look but capped below bright
        if preset.get("mode") != "light":
            alpha_base = int(165 * 0.95)
        inten_scale *= 1.16
        dim_post_scale = 0.94
    alpha = int(alpha_base * preset["opacity"] * max(0.35, preset["brightnessScale"]) * inten_scale)
    # Make A slightly more noticeable while keeping below B
    if _id == "A" and st not in {"brighter", "on"}:
        alpha = int(alpha * 1.45)
    if st in {"dimmer", "off"}:
        alpha = int(alpha * dim_post_scale)
    alpha = max(0, min(255, alpha))
    fill_color = (*_ensure_rgb(preset["color"]), alpha)
    draw.ellipse(bbox, fill=fill_color)
    blur_ratio = 0.20
    if st in {"brighter", "on"}:
        blur_ratio = 0.16
    elif st in {"dimmer", "off"}:
        blur_ratio = 0.16
        if _id == "A":
            blur_ratio = 0.14
    blur_radius = max(1.0, preset["glowRadius"] * blur_ratio)
    overlay = overlay.filter(ImageFilter.GaussianBlur(radius=blur_radius))
    m = _segmented_bulb_inner_mask(canvas, bbox, inner_margin_px=inner_margin_px)
    clipped = Image.composite(overlay, Image.new("RGBA", canvas.size, (0, 0, 0, 0)), m)
    composited = Image.alpha_composite(canvas_rgba, clipped)
    return composited.convert("RGB")


def _annotate_states(canvas, specs, title=None):
    if not specs:
        return canvas

    overlay = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    font = ImageFont.load_default()

    lines = []
    if title:
        lines.append(title)
    for spec in specs:
        label = spec["preset"].get("label", spec["state"])
        lines.append(f"{spec['id']}: {label}")

    padding = 6
    line_height = font.size + 4
    block_height = len(lines) * line_height + padding * 2
    width = canvas.size[0]
    y0 = max(0, canvas.size[1] - block_height - 8)
    draw.rectangle([0, y0, width, y0 + block_height], fill=(0, 0, 0, 140))

    y_cursor = y0 + padding
    for line in lines:
        draw.text((8, y_cursor), line, fill=(255, 255, 255, 240), font=font)
        y_cursor += line_height

    return Image.alpha_composite(canvas.convert("RGBA"), overlay).convert("RGB")


def generate_state_overlay_image(
    image_path,
    specs,
    output_path,
    *,
    annotate=False,
    title=None,
):
    """使用确定性 overlay 渲染灯泡亮度变化。"""

    if not os.path.exists(image_path):
        raise FileNotFoundError(f"找不到电路图: {image_path}")

    canvas = Image.open(image_path).convert("RGB")
    for spec in specs:
        canvas = _apply_visual_preset(canvas, spec)
    if annotate:
        canvas = _annotate_states(canvas, specs, title=title)

    os.makedirs(os.path.dirname(output_path) or ".", exist_ok=True)
    canvas.save(output_path)
    return output_path


def generate_visual_with_diffusion(
    image_path,
    bulb_geometries,
    target_state,
    output_path,
    *,
    mode="overlay",
    base_prompt=None,
    annotate=True,
    title=None,
    diffusion_kwargs=None,
):
    """高层接口：根据 target_state 生成可视化。

    mode="overlay" 使用确定性叠加；mode="diffusion" 调用 SD inpaint。
    返回字典，包含 specs 与 bulb_prompts，方便后续挂接 ControlNet。"""

    specs = build_state_specs(target_state, bulb_geometries, base_prompt=base_prompt)
    bulb_prompts = [s["bulb_prompt"] for s in specs]
    state_summary = ", ".join(f"bulb {s['id']} {s['preset'].get('label', s['state'])}" for s in specs)
    global_prompt = base_prompt or DEFAULT_BASE_PROMPT
    if state_summary:
        global_prompt = f"{global_prompt}, {state_summary}"

    if mode == "diffusion":
        diff_kwargs = dict(diffusion_kwargs or {})
        diff_kwargs.pop("image_path", None)
        diff_kwargs.pop("bboxes", None)
        diff_kwargs.pop("prompt", None)
        diff_kwargs.pop("output_path", None)
        diff_kwargs.pop("bulb_prompts", None)
        result_path = render_counterfactual_gif(
            image_path=image_path,
            bboxes=[s["bbox"] for s in specs],
            prompt=global_prompt,
            output_path=output_path,
            bulb_prompts=bulb_prompts,
            **diff_kwargs,
        )
    else:
        result_path = generate_state_overlay_image(
            image_path,
            specs,
            output_path,
            annotate=annotate,
            title=title,
        )

    return {
        "mode": mode,
        "output_path": result_path,
        "specs": specs,
        "bulb_prompts": bulb_prompts,
    }


# ---------- v3: 颜色推断 / Canny 挖洞 / 光晕种子 ----------

def _infer_glow_style(prompt, strength):
    """根据 prompt 关键词与 strength 推断 init glow 的颜色与强度。

    返回 (color_rgb, intensity_0_1, kind)
    kind ∈ {"bright", "medium", "dim", "burnt"}
    """
    p = (prompt or "").lower()
    if any(k in p for k in ["burnt", "charred", "smoke", "broken filament", "burned"]):
        return (40, 40, 40), 0.0, "burnt"
    if any(k in p for k in ["bright", "intense", "high power", "strong", "golden"]):
        return (255, 225, 70), 0.95, "bright"
    if any(k in p for k in ["dim", "faint", "weak", "barely", "low power"]):
        return (255, 110, 50), 0.30, "dim"
    if "orange" in p or "moderate" in p or "medium" in p:
        return (255, 170, 60), 0.60, "medium"
    # fallback: 用 strength 反推
    if strength >= 0.50:
        return (255, 215, 70), 0.85, "bright"
    if strength <= 0.40:
        return (255, 110, 50), 0.28, "dim"
    return (255, 170, 60), 0.55, "medium"


def _canny_with_holes(img, hole_bboxes, low=80, high=200, hole_expand=22):
    """生成 Canny 控制图，但灯泡 bbox 区域清零，让 ControlNet 不锁住该区域。

    这是 v3 的关键修复：原版 Canny 把灯泡内部的波浪线锁死，
    导致 SD 无法在灯泡位置画出辉光。挖洞后 SD 在该区域可以自由生成。
    """
    arr = np.array(img.convert("RGB"))
    gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)
    edges = cv2.Canny(gray, low, high)
    H, W = edges.shape
    for bb in hole_bboxes:
        x1 = max(0, int(bb[0]) - hole_expand)
        y1 = max(0, int(bb[1]) - hole_expand)
        x2 = min(W, int(bb[2]) + hole_expand)
        y2 = min(H, int(bb[3]) + hole_expand)
        edges[y1:y2, x1:x2] = 0
    edges3 = np.stack([edges] * 3, axis=-1)
    return Image.fromarray(edges3)


def _seed_glow_into_canvas(canvas, bbox, color, intensity, expand_factor=2.5):
    """在 canvas 上以 bbox 中心为圆心绘制高斯径向渐变光晕，作为 SD 的 init image。

    SD inpaint 从带光晕的初始图开始去噪，比从黑白线稿"凭空想象出光"成功率高得多。
    """
    if intensity < 0.01:
        # burnt：用一抹暗灰当种子
        cx = (bbox[0] + bbox[2]) / 2
        cy = (bbox[1] + bbox[3]) / 2
        bw = bbox[2] - bbox[0]
        bh = bbox[3] - bbox[1]
        radius = max(bw, bh) * 0.8
        overlay = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(overlay)
        d.ellipse([cx - radius, cy - radius, cx + radius, cy + radius],
                  fill=(40, 40, 40, 140))
        canvas_rgba = canvas.convert("RGBA")
        canvas_rgba = Image.alpha_composite(canvas_rgba, overlay)
        return canvas_rgba.convert("RGB")

    cx = (bbox[0] + bbox[2]) / 2
    cy = (bbox[1] + bbox[3]) / 2
    bw = bbox[2] - bbox[0]
    bh = bbox[3] - bbox[1]
    radius = max(bw, bh) * expand_factor / 2.0
    sigma = radius * 0.55

    H, W = canvas.size[1], canvas.size[0]
    Y, X = np.ogrid[:H, :W]
    dist2 = (X - cx) ** 2 + (Y - cy) ** 2
    falloff = np.exp(-dist2 / (2 * sigma * sigma))
    falloff = np.clip(falloff * intensity, 0.0, 1.0)

    overlay_arr = np.zeros((H, W, 4), dtype=np.float32)
    overlay_arr[..., 0] = color[0]
    overlay_arr[..., 1] = color[1]
    overlay_arr[..., 2] = color[2]
    overlay_arr[..., 3] = falloff * 200.0  # max alpha 200/255

    overlay = Image.fromarray(overlay_arr.astype(np.uint8), "RGBA")
    canvas_rgba = canvas.convert("RGBA")
    canvas_rgba = Image.alpha_composite(canvas_rgba, overlay)
    return canvas_rgba.convert("RGB")


def render_counterfactual_gif(
    image_path,
    bboxes,
    prompt,
    output_path,
    n_frames=4,
    strength_start=0.15,
    strength_end=0.25,
    fps=5,
    guidance_scale=4.0,
    num_inference_steps=10,
    seed=42,
    bulb_prompts=None,
    per_bulb_inpaint=True,
    control_mode="canny",
    base_image_path=None,
    use_segmentation=False,
    segmentation_margin_px=3,
    baseline_overlay=True,
):
    """
    生成反事实电路图 GIF（v2 优化版）。

    改进点：
    - 逐灯泡独立 Inpaint（若提供 bulb_prompts）
    - 羽化 mask + Alpha 合成回原图
    - 脉动呼吸帧（sin 波 strength）
    - 更低 strength 保持原图风格

    Parameters
    ----------
    image_path : str
        原始电路图路径。
    bboxes : list[list[int]]
        灯泡区域 bbox 列表。
    prompt : str
        全局 prompt（当 bulb_prompts 为 None 时作为 fallback）。
    output_path : str
        输出 .gif 路径。
    bulb_prompts : list[dict], optional
        逐灯泡配置列表，每项：
        {"bbox": [x1,y1,x2,y2], "prompt": "...", "strength": 0.5}
    """
    if not os.path.exists(image_path):
        raise FileNotFoundError(f"找不到电路图: {image_path}")

    if base_image_path and os.path.exists(base_image_path):
        orig = Image.open(base_image_path).convert("RGB")
    else:
        orig = Image.open(image_path).convert("RGB")
    pipe = get_pipeline()

    def _pick_preset(state_key, kind_hint):
        if state_key and state_key in STATE_VISUAL_PRESETS:
            return dict(STATE_VISUAL_PRESETS[state_key])
        for key, preset in STATE_VISUAL_PRESETS.items():
            if preset.get("kind") == kind_hint:
                return dict(preset)
        return dict(STATE_VISUAL_PRESETS["same"])

    # ---- 1. 收集每个灯泡的种子配置（颜色 + 强度） ----
    if bulb_prompts:
        specs = []
        overlay_specs = []
        for idx, bp in enumerate(bulb_prompts):
            prompt_local = bp.get("prompt", prompt)
            color = bp.get("color")
            intensity = bp.get("intensity")
            kind = bp.get("kind")
            if color is None or intensity is None or kind is None:
                inferred_color, inferred_intensity, inferred_kind = _infer_glow_style(
                    prompt_local, bp.get("strength", 0.5)
                )
                color = color or inferred_color
                intensity = intensity if intensity is not None else inferred_intensity
                kind = kind or inferred_kind
            bulb_id = bp.get("id") or bp.get("label") or bp.get("bulb_id") or (chr(ord('A') + idx) if idx < 26 else f"B{idx}")
            specs.append({
                "id": bulb_id,
                "bbox": bp["bbox"],
                "prompt": prompt_local,
                "color": _ensure_rgb(color),
                "intensity": float(max(0.0, min(1.0, intensity))),
                "kind": kind,
                "state": bp.get("state"),
            })
            preset_copy = _pick_preset(bp.get("state"), kind)
            preset_copy["color"] = _ensure_rgb(color)
            preset_copy["intensity"] = float(max(0.0, min(1.0, intensity)))
            overlay_specs.append({
                "id": bulb_id,
                "bbox": bp["bbox"],
                "state": bp.get("state") or kind,
                "preset": preset_copy,
            })
    else:
        color, intensity, kind = _infer_glow_style(prompt, 0.5)
        specs = []
        overlay_specs = []
        for i, bb in enumerate(bboxes):
            letter = chr(ord('A') + i) if i < 26 else f"B{i}"
            specs.append({
                "id": letter,
                "bbox": bb,
                "prompt": prompt,
                "color": color,
                "intensity": intensity,
                "kind": kind,
                "state": None,
            })
            preset_copy = _pick_preset(None, kind)
            preset_copy["color"] = _ensure_rgb(color)
            preset_copy["intensity"] = float(max(0.0, min(1.0, intensity)))
            overlay_specs.append({
                "id": letter,
                "bbox": bb,
                "state": kind,
                "preset": preset_copy,
            })

    raw_bboxes = [s["bbox"] for s in specs]

    # ---- 1.5. 生成确定性 overlay 作为 baseline，约束 SD 输出 ----
    if baseline_overlay:
        overlay_base = orig.copy()
        for ov_spec in overlay_specs:
            if use_segmentation:
                _id = (ov_spec.get("id") or "").upper()
                # Keep B unchanged; align A/C mask margin with B to enlarge their area slightly vs prior
                if _id in {"A", "C"}:
                    adj = max(0, int(segmentation_margin_px) - 2)
                else:
                    adj = max(1, int(segmentation_margin_px))
                overlay_base = _apply_visual_preset_masked(overlay_base, ov_spec, inner_margin_px=adj)
            else:
                overlay_base = _apply_visual_preset(overlay_base, ov_spec)
    else:
        overlay_base = orig.copy()

    # ---- 2. 使用传入的 strength 参数（极低强度以保留线稿） ----
    # 脉动呼吸：在 strength_start 和 strength_end 之间变化
    amplitude = (strength_end - strength_start) / 2.0
    base_strength = (strength_start + strength_end) / 2.0
    strengths = [
        base_strength + amplitude * math.sin(2 * math.pi * i / n_frames)
        for i in range(n_frames)
    ]
    strengths = [max(strength_start, min(strength_end, s)) for s in strengths]

    # ---- 3. 统一 prompt：强调 schematic 线稿的完整性 ----
    schematic_suffix = (
        "precise electrical schematic, crisp black ink lines, minimal background, "
        "no extra symbols, no text, high contrast"
    )
    if any(s["kind"] == "burnt" for s in specs):
        unified_prompt = (
            prompt + ", burnt or charred bulb glass, faint smoke, " + schematic_suffix
        )
    else:
        unified_prompt = (
            prompt + ", controlled glowing filament halo, warm volumetric light, " + schematic_suffix
        )

    negative_prompt = (
        NEGATIVE_PROMPT
        + ", extra wires, duplicate bulbs, distorted circuit, messy glow, handwriting"
    )

    frames = []
    print(
        f"🎨 渲染 {n_frames} 帧（v4：逐灯泡 inpaint + 自适应强度）→ {output_path}"
    )

    for frame_idx, s in enumerate(strengths):
        frame_img = overlay_base.copy()
        frame_pulse = 0.85 + 0.15 * math.sin(2 * math.pi * frame_idx / n_frames)
        print(f"  · frame {frame_idx+1}/{n_frames}  strength={s:.3f}")

        for spec in specs:
            # 颜色变化严格限制在原始 bbox 内
            x1, y1, x2, y2 = spec["bbox"]
            x1, y1, x2, y2 = int(x1), int(y1), int(x2), int(y2)
            
            # 生成缩小的 mask：只覆盖灯泡圆圈的 85%
            # 这样边缘 15% 会被硬边界裁剪，光晕范围更小
            # shrink_factor=0.85 是最激进的设置，可以最大程度限制光晕
            if use_segmentation:
                _id = (spec.get("id") or "").upper()
                # Align A/C with B: remove extra shrink so A/C area becomes fuller and hugs edge
                if _id in {"A", "C"}:
                    adj_margin = max(0, int(segmentation_margin_px) - 2)
                else:
                    adj_margin = int(segmentation_margin_px)
                local_mask = _segmented_bulb_inner_mask(orig, spec["bbox"], inner_margin_px=adj_margin)
            else:
                local_mask = _feathered_mask(orig.size, spec["bbox"], feather_radius=0, shrink_factor=0.85)
            
            # ControlNet：只在灯泡区域生成边缘约束
            if control_mode == "canny_soft":
                control = _canny_with_holes(orig, [spec["bbox"]], low=60, high=160, hole_expand=8)
            elif control_mode == "canny_sharp":
                control = _canny_with_holes(orig, [spec["bbox"]], low=110, high=240, hole_expand=12)
            else:
                control = _canny_with_holes(orig, [spec["bbox"]], low=90, high=210, hole_expand=10)

            # 准备 inpaint 输入：只在 mask 区域修改，其他地方保持原样
            canvas = frame_img.copy()
            inten = spec["intensity"] * frame_pulse
            
            # 简化 prompt：只说颜色，不说光晕
            base_prompt = spec.get("prompt") or prompt
            if spec["kind"] == "burnt":
                local_suffix = "burnt black bulb, no glow"
            elif spec["kind"] == "dim":
                # Keep the same warm/yellow style as bright bulbs, but lower brightness
                local_suffix = "warm yellow bulb, soft light, low brightness"
            elif spec["kind"] == "medium":
                local_suffix = "warm orange bulb"
            else:
                local_suffix = "bright golden yellow bulb"
            local_prompt = f"circuit diagram, {local_suffix}, no halo, no glow, sharp edges"

            generator = torch.Generator(device="cpu").manual_seed(seed + frame_idx + hash(spec["prompt"]) % 97)
            result = pipe(
                prompt=local_prompt,
                negative_prompt=negative_prompt,
                image=canvas,
                mask_image=local_mask,
                control_image=control,
                controlnet_conditioning_scale=0.98,  # 最强约束
                num_inference_steps=num_inference_steps,
                guidance_scale=min(guidance_scale, 5.0),  # 更低的 guidance
                strength=float(s),
                generator=generator,
            ).images[0]

            frame_img = _alpha_composite_region(frame_img, result, local_mask)

        frames.append(frame_img)

    os.makedirs(os.path.dirname(output_path) or ".", exist_ok=True)
    imageio.mimsave(output_path, frames, fps=fps, loop=0)
    print(f"✅ 已保存: {output_path} ({len(frames)} 帧)")
    return output_path


# ---------- 向后兼容旧接口 ----------

def generate_q29_dynamic_feedback(image_path, target_bulb, is_getting_brighter):
    """旧接口兼容。"""
    bulb_bboxes = {"A": [505, 130, 575, 180], "B": [645, 170, 720, 220]}
    bb = bulb_bboxes.get(target_bulb, [0, 0, 10, 10])

    if is_getting_brighter:
        prompt = "bright intense golden yellow glowing lightbulb, strong warm radial light, high power"
        strength = 0.55
    else:
        prompt = "dim faint lightbulb, very weak pale glow, low power, barely lit"
        strength = 0.38

    out = f"data/q29_bulb_{target_bulb}_dynamic.gif"
    return render_counterfactual_gif(
        image_path=image_path,
        bboxes=[bb],
        prompt=prompt,
        output_path=out,
        bulb_prompts=[{"bbox": bb, "prompt": prompt, "strength": strength}],
    )


# ---------- LaMa + SD 混合方案 ----------

def render_counterfactual_gif_lama_first(
    image_path,
    bboxes,
    prompt,
    output_path,
    n_frames=4,
    fps=5,
    seed=42,
    bulb_prompts=None,
    use_sd_enhancement=False,
    sd_strength=0.2,
):
    """
    LaMa + SD 混合方案：先用 LaMa 精确填充颜色，再用 SD 增强光晕
    
    Parameters
    ----------
    image_path : str
        原始电路图路径
    bboxes : list[list[int]]
        灯泡 bbox 列表
    prompt : str
        全局 prompt（用于 SD 增强）
    output_path : str
        输出 .gif 路径
    n_frames : int
        帧数
    fps : int
        帧率
    seed : int
        随机种子
    bulb_prompts : list[dict]
        灯泡配置列表，每项包含：
        {
            "bbox": [x1, y1, x2, y2],
            "color": (R, G, B),
            "intensity": 0.0-1.0
        }
    use_sd_enhancement : bool
        是否用 SD 增强光晕效果
    sd_strength : float
        SD 增强的强度
    """
    from modules.lama_inpaint import lama_inpaint_bulb
    
    if not os.path.exists(image_path):
        raise FileNotFoundError(f"找不到电路图: {image_path}")
    
    orig = Image.open(image_path).convert("RGB")
    
    # 收集灯泡配置
    if bulb_prompts:
        specs = []
        for bp in bulb_prompts:
            color = bp.get("color")
            intensity = bp.get("intensity", 0.8)
            if color is None or intensity is None:
                color = (255, 200, 100)
                intensity = 0.7
            specs.append({
                "bbox": bp["bbox"],
                "color": color,
                "intensity": intensity,
            })
    else:
        specs = []
        for bb in bboxes:
            specs.append({
                "bbox": bb,
                "color": (255, 200, 100),
                "intensity": 0.7,
            })
    
    frames = []
    print(f"🦙 LaMa + SD 混合方案 → {output_path}")
    
    for frame_idx in range(n_frames):
        frame_pulse = 0.85 + 0.15 * math.sin(2 * math.pi * frame_idx / n_frames)
        print(f"  · frame {frame_idx+1}/{n_frames}")
        
        # 步骤 1：LaMa 精确填充颜色
        frame_img = orig.copy()
        for spec in specs:
            inten = spec["intensity"] * frame_pulse
            frame_img = lama_inpaint_bulb(
                image=frame_img,
                bbox=spec["bbox"],
                color=spec["color"],
                intensity=inten
            )
        
        # 步骤 2：可选的 SD 增强
        if use_sd_enhancement:
            pipe = get_pipeline()
            for spec in specs:
                x1, y1, x2, y2 = spec["bbox"]
                x1, y1, x2, y2 = int(x1), int(y1), int(x2), int(y2)
                
                # 扩大的 mask（灯泡周围）
                expand_px = 20
                expanded_bbox = [
                    max(0, x1 - expand_px),
                    max(0, y1 - expand_px),
                    min(orig.size[0], x2 + expand_px),
                    min(orig.size[1], y2 + expand_px),
                ]
                
                local_mask = _feathered_mask(orig.size, expanded_bbox, feather_radius=8)
                
                # ControlNet
                control = _canny_with_holes(orig, [spec["bbox"]], low=90, high=210, hole_expand=10)
                
                # SD 增强 prompt
                local_prompt = f"circuit diagram, add warm glow around the bulb, no halo, sharp edges"
                
                generator = torch.Generator(device="cpu").manual_seed(seed + frame_idx)
                result = pipe(
                    prompt=local_prompt,
                    negative_prompt="extra wires, changed lines, moved components, distorted circuit, blur",
                    image=frame_img,
                    mask_image=local_mask,
                    control_image=control,
                    controlnet_conditioning_scale=0.95,
                    num_inference_steps=8,
                    guidance_scale=4.0,
                    strength=sd_strength,
                    generator=generator,
                ).images[0]
                
                frame_img = _alpha_composite_region(frame_img, result, local_mask)
        
        frames.append(frame_img)
    
    os.makedirs(os.path.dirname(output_path) or ".", exist_ok=True)
    imageio.mimsave(output_path, frames, fps=fps, loop=0)
    print(f"✅ 已保存: {output_path} ({len(frames)} 帧)")
    return output_path


if __name__ == "__main__":
    test_img = "data/test_c3.png"
    generate_q29_dynamic_feedback(test_img, "A", is_getting_brighter=True)
    generate_q29_dynamic_feedback(test_img, "B", is_getting_brighter=False)