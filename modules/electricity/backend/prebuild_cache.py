"""
离线批量预生成所有题目 × 所有选项的反事实 GIF。

使用：
    python prebuild_cache.py            # 生成所有题所有选项
    python prebuild_cache.py q29        # 仅 q29
    python prebuild_cache.py q29 A      # 仅 q29 的 A 选项
    python prebuild_cache.py --force    # 已存在的也重做

产物：data/cache/<qid>_<option>.gif
"""

import argparse
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from modules.programmatic_render import (
    render_programmatic_gif,
    render_comparison_gif,
    effects_from_physics,
)
from modules.physics_engine import simulate

ROOT = Path(__file__).resolve().parent
QUESTIONS_DIR = ROOT / "data" / "questions"
CACHE_DIR = ROOT / "data" / "cache"


def load_questions():
    qs = {}
    for fp in QUESTIONS_DIR.glob("*.json"):
        with open(fp, "r", encoding="utf-8") as f:
            cfg = json.load(f)
        qs[cfg["id"]] = cfg
    return qs


def _get_bboxes_map(qcfg):
    """从 image_bboxes (list) + bulbs (list) 构造 {bulb_id: bbox} 映射。"""
    bboxes_raw = qcfg.get("image_bboxes", [])
    bulbs = qcfg.get("bulbs", [])
    # image_bboxes 和 bulbs 按顺序一一对应
    bboxes_map = {}
    for i, b in enumerate(bulbs):
        if i < len(bboxes_raw):
            bboxes_map[b["id"]] = bboxes_raw[i]
    return bboxes_map


def build_one(qcfg, option_key, force=False, use_sd=False):
    qid = qcfg["id"]
    opt = next((o for o in qcfg["options"] if o["key"] == option_key), None)
    if opt is None:
        print(f"⚠️  {qid} 没有选项 {option_key}，跳过")
        return

    out_path = CACHE_DIR / f"{qid}_{option_key}.gif"
    if out_path.exists() and not force:
        print(f"⏭️  已存在，跳过: {out_path.name}（用 --force 覆盖）")
        return

    # 获取源图路径
    image_path = qcfg.get("feedback_image") or qcfg.get("image")
    if not image_path:
        print(f"⚠️  {qid} 未设置 image / feedback_image 字段，跳过")
        return
    image_path = str(ROOT / image_path) if not Path(image_path).is_absolute() else image_path

    print(f"\n===== {qid} / 选项 {option_key} =====")

    if use_sd:
        # ---------- SD 管线 ----------
        prompt = opt.get("counterfactual_prompt")
        if not prompt:
            print(f"⚠️  {qid}/{option_key} 缺少 counterfactual_prompt，跳过")
            return
        bboxes = qcfg.get("feedback_bboxes") or qcfg.get("image_bboxes")
        if not bboxes:
            print(f"⚠️  {qid} 未设置 image_bboxes / feedback_bboxes，跳过")
            return
        from modules.dynamic_ai_gen import render_counterfactual_gif
        print(f"🎨 [SD 模式] prompt: {prompt}")
        render_counterfactual_gif(
            image_path=image_path,
            bboxes=bboxes,
            prompt=prompt,
            output_path=str(out_path),
            n_frames=8,
        )
    else:
        # ---------- 程序化渲染（默认） ----------
        bboxes_map = _get_bboxes_map(qcfg)
        if not bboxes_map:
            print(f"⚠️  {qid} 无法构造 bboxes_map（缺 image_bboxes 或 bulbs）")
            return

        bulbs = qcfg.get("bulbs", [])

        # 派生 claimed_effects（学生选择的状态）
        claimed = opt.get("claimed_powers")
        if claimed:
            labels = opt.get("claimed_labels", {})
            fake_physics = {
                "elements": {f"R_{k}": {"power": float(v)} for k, v in claimed.items()}
            }
            claimed_effects = effects_from_physics(
                fake_physics, bulbs, P_ref=6.0, labels=labels
            )
        else:
            claimed_effects = opt.get("bulb_effects")
            if not claimed_effects:
                print(f"⚠️  {qid}/{option_key} 缺少 claimed_powers 与 bulb_effects，跳过")
                return

        # 正确选项 → 单图；错误选项 → 对比模式
        if opt.get("correct"):
            print(f"✨ [单图·正确] {qid}/{option_key} powers={claimed}")
            render_programmatic_gif(
                image_path=image_path,
                bboxes_map=bboxes_map,
                bulb_effects=claimed_effects,
                output_path=str(out_path),
                n_frames=12,
                fps=8,
            )
        else:
            # 用 physics_engine 算"开关闭合后"的真实功率作为右侧参考
            components = qcfg.get("components", [])
            switch_id = qcfg.get("switch_id")
            if not components or not switch_id:
                print(f"⚠️  {qid} 缺 components/switch_id，退化为单图模式")
                render_programmatic_gif(
                    image_path=image_path, bboxes_map=bboxes_map,
                    bulb_effects=claimed_effects, output_path=str(out_path),
                    n_frames=12, fps=8,
                )
                return

            real_phys = simulate(components, overrides={switch_id: True})
            elems = real_phys["elements"]
            real_powers = {b["id"]: elems[f"R_{b['id']}"]["power"] for b in bulbs}
            real_labels = {
                bid: f"{bid} {P:.2f}W" for bid, P in real_powers.items()
            }
            real_effects = effects_from_physics(
                real_phys, bulbs, P_ref=6.0, labels=real_labels
            )
            print(f"✨ [对比·错误] {qid}/{option_key} claimed={claimed} vs real={real_powers}")
            render_comparison_gif(
                image_path=image_path,
                bboxes_map=bboxes_map,
                claimed_effects=claimed_effects,
                real_effects=real_effects,
                output_path=str(out_path),
                n_frames=12,
                fps=8,
            )


def visualize_bboxes(qcfg):
    """快速预览：在源图上把所有 bbox 画成红框，保存到 data/cache/<qid>_bbox_preview.png。
    不调用 SD，秒级完成。用于确认坐标对不对。"""
    image_path = qcfg.get("image")
    bboxes = qcfg.get("image_bboxes") or []
    if not image_path or not bboxes:
        print(f"⚠️  {qcfg['id']} 缺 image 或 image_bboxes")
        return
    image_path = ROOT / image_path
    img = Image.open(image_path).convert("RGB")
    draw = ImageDraw.Draw(img)
    for i, bb in enumerate(bboxes):
        draw.rectangle(bb, outline="red", width=3)
        draw.text((bb[0] + 4, bb[1] + 4), str(i), fill="red")
    out = CACHE_DIR / f"{qcfg['id']}_bbox_preview.png"
    img.save(out)
    print(f"🖼️  bbox 预览已保存: {out}  (图像尺寸 {img.size})")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("qid", nargs="?", help="只处理此题；省略=全部")
    ap.add_argument("option", nargs="?", help="只处理此选项；省略=全部")
    ap.add_argument("--force", action="store_true", help="覆盖已有缓存")
    ap.add_argument("--sd", action="store_true",
                    help="使用 SD+ControlNet 管线（需 GPU）；默认用程序化渲染")
    ap.add_argument("--visualize", action="store_true",
                    help="只把 bbox 画到源图上保存预览，不跑 SD（秒级）")
    args = ap.parse_args()

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    questions = load_questions()
    if not questions:
        print("❌ 没找到任何题目 JSON")
        sys.exit(1)

    if args.visualize:
        targets_q = [questions[args.qid]] if args.qid else list(questions.values())
        for q in targets_q:
            visualize_bboxes(q)
        return

    targets = []
    if args.qid:
        if args.qid not in questions:
            print(f"❌ 未知题目: {args.qid}")
            sys.exit(1)
        qcfg = questions[args.qid]
        keys = [args.option] if args.option else [o["key"] for o in qcfg["options"]]
        targets = [(qcfg, k) for k in keys]
    else:
        for qcfg in questions.values():
            for o in qcfg["options"]:
                targets.append((qcfg, o["key"]))

    print(f"📦 计划生成 {len(targets)} 个 GIF")
    for qcfg, key in targets:
        try:
            build_one(qcfg, key, force=args.force, use_sd=args.sd)
        except Exception as e:
            print(f"❌ {qcfg['id']}/{key} 失败: {e}")

    print("\n🎉 预生成完成")


if __name__ == "__main__":
    main()
