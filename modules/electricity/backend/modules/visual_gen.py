import cv2
import numpy as np
import torch
from PIL import Image, ImageDraw
from diffusers import StableDiffusionControlNetInpaintPipeline, ControlNetModel, UniPCMultistepScheduler
import os

def generate_circuit_effect(image_path, power_w, output_name):
    """
    【专业版】：基于局部重绘和遮罩技术的物理信息视觉生成 (Physics-Informed Inpainting)
    核心：100% 保护非电阻区域（包括文字标签），消灭字母乱码。
    """
    print(f"\n🚀 开始为 {output_name} 渲染物理特效...")
    
    if not os.path.exists(image_path):
        print(f"❌ 错误：找不到输入图片 {image_path}")
        return

    # 1. 准备图像
    orig_img = Image.open(image_path).convert("RGB")
    width, height = orig_img.size
    
    # 2. **核心突破：生成点火遮罩（Mask）**
    # 这一步在论文中是由 VLM (如 Qwen-VL) 解析拓扑后自动生成的。
    # 黑色意味着“保留原图不动”，白色意味着“允许生成光效”。
    # 我们根据 test_c3.png 的比例，锁定三个电阻的位置作为“白色点火点”。
    mask = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(mask)
    
    # 遮罩区域（必须为白色 255）： Circuit 1, 2, 3 的电阻区域
    draw.rectangle([310, 200, 410, 600], fill=255) # Circuit 1 电阻区域
    draw.rectangle([530, 200, 630, 600], fill=255) # Circuit 2 电阻区域
    draw.rectangle([750, 200, 950, 600], fill=255) # Circuit 3 电阻区域

    # 3. 提取边缘控制 (确保电阻不走形)
    image_np = np.array(orig_img)
    edges = cv2.Canny(image_np, 50, 150)
    edges = edges[:, :, None]
    edges = np.concatenate([edges, edges, edges], axis=2)
    control_image = Image.fromarray(edges)

    # 4. 物理规则驱动的提示词工程 (必须极其精简)
    if power_w > 0.5:
        prompt = "glowing resistor, brilliant crimson heat, strong red light, high energy"
    else:
        prompt = "dimly glowing resistor, faint pale orange warmth, low energy glow"
    
    # 必须把文字、背景列为 Negative
    negative_prompt = "text, text labels, blurry, messy, white box, text characters, complex background, matrix texture"

    # 5. 加载专业的 Inpaint + ControlNet 流水线
    print("⏳ 正在加载物理渲染引擎...")
    controlnet = ControlNetModel.from_pretrained(
        "lllyasviel/sd-controlnet-canny", torch_dtype=torch.float16
    )
    pipe = StableDiffusionControlNetInpaintPipeline.from_pretrained(
        "runwayml/stable-diffusion-v1-5",
        controlnet=controlnet,
        torch_dtype=torch.float16
    )
    
    pipe.scheduler = UniPCMultistepScheduler.from_config(pipe.scheduler.config)
    pipe.enable_model_cpu_offload()

    # 6. 执行生成（点火！）
    print(f"✨ 正在物理像素区域点火...")
    output_image = pipe(
        prompt, 
        negative_prompt=negative_prompt,
        image=orig_img,          # 输入原图
        mask_image=mask,         # 遮罩图：锁定除了电阻以外的所有像素
        control_image=control_image, # 边缘：保持形状
        num_inference_steps=25,
        guidance_scale=8.0,
        strength=0.9,            # 允许模型对遮罩区进行较强的物理渲染
    ).images[0]

    # 保存结果
    output_path = f"data/{output_name}.png"
    output_image.save(output_path)
    print(f"✅ 渲染完成！文件已保存至：{output_path}")

# ================= 测试入口 =================
if __name__ == "__main__":
    # 继续使用当前的题目进行测试
    test_img = "data/test_c3.png"
    
    # 我们只测试 Circuit 3 的高功率动态发光 (0.9W)
    generate_circuit_effect(test_img, 0.900, "paper_high_power_glow")