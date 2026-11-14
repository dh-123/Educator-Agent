from __future__ import annotations

import base64
import io
import logging
import os
from pathlib import Path
from typing import Optional

try:
    from PIL import Image, ImageEnhance, ImageFilter, ImageOps
except ImportError:  # pragma: no cover - Pillow 是项目依赖之一
    Image = None  # type: ignore

try:  # 网络请求在可用时才启用
    import requests
except ImportError:  # pragma: no cover
    requests = None  # type: ignore

_LOGGER = logging.getLogger(__name__)


def _config() -> dict[str, Optional[str]]:
    return {
        "enabled": os.getenv("ENABLE_DIFFUSION_STYLING", "0") == "1",
        "url": os.getenv("DIFFUSION_API_URL"),
        "api_key": os.getenv("DIFFUSION_API_KEY"),
        "model": os.getenv("DIFFUSION_MODEL", "stable-diffusion-xl"),
    }


def _fallback_style(png_path: str, out_path: str) -> Optional[str]:
    """轻量级的本地风格化：加纹理+色调，避免完全无效果。"""
    if Image is None:
        return None
    try:
        base = Image.open(png_path).convert("RGBA")
        paper = Image.new("RGBA", base.size, (245, 242, 235, 255))
        blended = Image.blend(paper, base, alpha=0.82)
        shaded = blended.filter(ImageFilter.UnsharpMask(radius=2, percent=90, threshold=3))
        shaded = ImageEnhance.Color(shaded).enhance(0.4)
        shaded = ImageOps.autocontrast(shaded, cutoff=2)
        Path(out_path).parent.mkdir(parents=True, exist_ok=True)
        shaded.save(out_path)
        return out_path
    except Exception as exc:  # pragma: no cover - 容错
        _LOGGER.warning("Fallback styling failed: %s", exc)
        return None


def _call_remote_diffusion(png_path: str, out_path: str, prompt: str, cfg: dict[str, Optional[str]]) -> Optional[str]:
    if not cfg.get("url") or not cfg.get("api_key"):
        return None
    if requests is None:
        _LOGGER.info("requests 未安装，跳过远程扩散调用")
        return None
    try:
        with open(png_path, "rb") as f:
            image_b64 = base64.b64encode(f.read()).decode("utf-8")
        payload = {
            "model": cfg.get("model"),
            "prompt": prompt,
            "image": image_b64,
            "strength": 0.55,
            "guidance": 7.0,
        }
        headers = {
            "Authorization": f"Bearer {cfg['api_key']}",
            "Content-Type": "application/json",
        }
        resp = requests.post(cfg["url"], json=payload, timeout=45)
        resp.raise_for_status()
        data = resp.json()
        img_str = None
        if isinstance(data, dict):
            img_str = data.get("image") or data.get("result")
            if img_str is None and isinstance(data.get("images"), list):
                img_str = data["images"][0]
        if not img_str:
            _LOGGER.warning("Diffusion API 未返回图像字段，响应 keys=%s", list(data.keys()))
            return None
        raw = base64.b64decode(img_str)
        Path(out_path).parent.mkdir(parents=True, exist_ok=True)
        with open(out_path, "wb") as fout:
            fout.write(raw)
        return out_path
    except Exception as exc:  # pragma: no cover - 网络/解析失败容错
        _LOGGER.warning("Diffusion API 调用失败：%s", exc)
        return None


def stylize_diagram(png_path: str,
                     out_path: Optional[str] = None,
                     prompt: Optional[str] = None) -> Optional[str]:
    """尝试用扩散模型为电路图做风格化增强, 返回输出路径。"""
    png_path = str(png_path)
    if not os.path.exists(png_path):
        return None

    cfg = _config()
    if not out_path:
        out_path = str(Path(png_path).with_name(Path(png_path).stem + "_styled.png"))

    prompt = prompt or "textbook style circuit diagram with soft shading, clean ink lines, classroom context"

    if cfg["enabled"]:
        styled = _call_remote_diffusion(png_path, out_path, prompt, cfg)
        if styled:
            return styled

    # 未启用或远程失败时，执行本地轻量风格化作为降级效果
    return _fallback_style(png_path, out_path)
