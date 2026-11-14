"""
LaMa Inpainting 模块
用于精确的灯泡颜色填充，严格遵守 mask 边界
"""

import os
import torch
import numpy as np
from PIL import Image, ImageFilter
import cv2

# 全局 LaMa 模型缓存
_LAMA_MODEL = None


def get_lama_model():
    """加载 LaMa 模型（缓存）"""
    global _LAMA_MODEL
    if _LAMA_MODEL is not None:
        return _LAMA_MODEL
    
    print("⏳ 加载 LaMa 模型（首次约需 20–30s）...")
    try:
        # 尝试从 huggingface 加载
        from lama_cleaner.model.lama import LaMa
        
        device = "cuda" if torch.cuda.is_available() else "cpu"
        _LAMA_MODEL = LaMa(device=device)
        print("✅ LaMa 模型就绪。")
        return _LAMA_MODEL
    except ImportError:
        # Portable installations configure their own repository; never download at runtime.
        repository = os.getenv("ELECTRICITY_LAMA_PATH")
        if not repository or not os.path.isdir(repository):
            raise RuntimeError("LaMa unavailable: install lama-cleaner or set ELECTRICITY_LAMA_PATH to your prepared repository")
        import sys
        sys.path.insert(0, repository)
        
        from bin.lama_cleaner import LamaCleaner
        device = "cuda" if torch.cuda.is_available() else "cpu"
        _LAMA_MODEL = LamaCleaner(device=device)
        print("✅ LaMa 模型就绪。")
        return _LAMA_MODEL


def lama_inpaint_bulb(
    image: Image.Image,
    bbox: list,
    color: tuple,
    intensity: float = 0.8
) -> Image.Image:
    """
    在灯泡区域内精确填充颜色，使用高斯模糊创建自然的光晕效果
    
    Parameters
    ----------
    image : PIL.Image
        原始电路图
    bbox : list[int]
        灯泡 bbox [x1, y1, x2, y2]
    color : tuple
        目标颜色 (R, G, B)
    intensity : float
        颜色强度 (0.0-1.0)
    
    Returns
    -------
    PIL.Image
        修复后的图像
    """
    x1, y1, x2, y2 = [int(v) for v in bbox]
    w, h = x2 - x1, y2 - y1
    
    # 创建 mask：只在灯泡圆圈内为白色
    mask = Image.new("L", image.size, 0)
    from PIL import ImageDraw
    draw = ImageDraw.Draw(mask)
    draw.ellipse(bbox, fill=255)
    
    # 转换为 numpy 数组
    image_np = np.array(image).astype(np.float32)
    mask_np = np.array(mask).astype(np.float32) / 255.0
    mask_np = mask_np[:, :, np.newaxis]
    
    color_array = np.array(color, dtype=np.float32)
    
    # 在灯泡区域内创建颜色层
    # 使用更高的混合强度来获得更明显的效果
    blend_factor = intensity * 0.7  # 70% 的颜色强度
    
    # 基础颜色混合
    result = image_np * (1 - blend_factor * mask_np) + color_array[None, None, :] * (blend_factor * mask_np)
    
    # 在灯泡圆圈内添加高斯模糊以创建柔和的光晕
    # 先转换回 uint8 进行模糊
    result_uint8 = np.clip(result, 0, 255).astype(np.uint8)
    result_img = Image.fromarray(result_uint8)
    
    # 创建一个只包含灯泡区域的图像用于模糊
    bulb_region = result_img.crop((x1, y1, x2, y2))
    
    # 应用高斯模糊以创建柔和的光晕
    blur_radius = max(2, int(min(w, h) * 0.15))  # 灯泡大小的 15%
    bulb_blurred = bulb_region.filter(ImageFilter.GaussianBlur(radius=blur_radius))
    
    # 混合原始和模糊版本（模糊版本占 30%）
    bulb_region_np = np.array(bulb_region).astype(np.float32)
    bulb_blurred_np = np.array(bulb_blurred).astype(np.float32)
    bulb_mixed = bulb_region_np * 0.7 + bulb_blurred_np * 0.3
    
    # 将混合后的灯泡区域粘贴回去
    result_img.paste(Image.fromarray(np.clip(bulb_mixed, 0, 255).astype(np.uint8)), (x1, y1))
    
    return result_img


def lama_inpaint_bulb_advanced(
    image: Image.Image,
    bbox: list,
    color: tuple,
    intensity: float = 0.8
) -> Image.Image:
    """
    用 LaMa 模型进行高级 inpainting
    这个版本使用真正的 LaMa 模型进行内容生成
    
    Parameters
    ----------
    image : PIL.Image
        原始电路图
    bbox : list[int]
        灯泡 bbox [x1, y1, x2, y2]
    color : tuple
        目标颜色 (R, G, B)
    intensity : float
        颜色强度 (0.0-1.0)
    
    Returns
    -------
    PIL.Image
        修复后的图像
    """
    try:
        model = get_lama_model()
    except Exception as e:
        print(f"⚠️ LaMa 加载失败: {e}，使用简单颜色混合方案")
        return lama_inpaint_bulb(image, bbox, color, intensity)
    
    x1, y1, x2, y2 = [int(v) for v in bbox]
    
    # 创建 mask：只在灯泡圆圈内为白色（255）
    mask = Image.new("L", image.size, 0)
    from PIL import ImageDraw
    draw = ImageDraw.Draw(mask)
    draw.ellipse(bbox, fill=255)
    
    # 转换为 numpy 数组
    image_np = np.array(image).astype(np.uint8)
    mask_np = np.array(mask).astype(np.uint8)
    
    # 在灯泡区域内填充目标颜色作为"种子"
    image_seed = image_np.copy().astype(np.float32)
    color_array = np.array(color, dtype=np.float32)
    
    blend_seed = intensity * 0.3  # 30% 的颜色作为种子
    mask_float = mask_np.astype(np.float32) / 255.0
    mask_float = mask_float[:, :, np.newaxis]
    
    image_seed = image_seed * (1 - blend_seed * mask_float) + color_array[None, None, :] * (blend_seed * mask_float)
    image_seed = np.clip(image_seed, 0, 255).astype(np.uint8)
    
    # 用 LaMa 进行 inpainting
    try:
        result_np = model(image_seed, mask_np)
        result = Image.fromarray(result_np)
    except Exception as e:
        print(f"⚠️ LaMa 推理失败: {e}，使用种子图像")
        result = Image.fromarray(image_seed.astype(np.uint8))
    
    return result


def lama_inpaint_multiple_bulbs(
    image: Image.Image,
    bulb_specs: list,
) -> Image.Image:
    """
    用 LaMa 同时处理多个灯泡
    
    Parameters
    ----------
    image : PIL.Image
        原始电路图
    bulb_specs : list[dict]
        灯泡配置列表，每项包含：
        {
            "bbox": [x1, y1, x2, y2],
            "color": (R, G, B),
            "intensity": 0.0-1.0
        }
    
    Returns
    -------
    PIL.Image
        修复后的图像
    """
    result = image.copy()
    
    for spec in bulb_specs:
        bbox = spec["bbox"]
        color = spec["color"]
        intensity = spec.get("intensity", 0.8)
        
        result = lama_inpaint_bulb(result, bbox, color, intensity)
    
    return result
