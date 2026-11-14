import base64
import json
import os
from openai import OpenAI

api_key = os.getenv("OPENAI_API_KEY")
base_url = os.getenv("OPENAI_BASE_URL", "https://dashscope.aliyuncs.com/compatible-mode/v1")
if not api_key:
    raise RuntimeError("OPENAI_API_KEY is missing. 请通过环境变量配置千问的 API Key。")

client = OpenAI(api_key=api_key, base_url=base_url)

def encode_image(image_path):
    """将电路图转换为 Base64 编码，供多模态模型读取"""
    if not os.path.exists(image_path):
        raise FileNotFoundError(f"❌ 找不到图片文件: {image_path}，请检查路径！")
    with open(image_path, "rb") as image_file:
        return base64.b64encode(image_file.read()).decode('utf-8')

def extract_netlist_from_image(image_path):
    """调用千问 Vision API 提取电路图的 SPICE 网表"""
    vision_model = os.getenv("OPENAI_VISION_MODEL", os.getenv("OPENAI_MODEL", "qwen-vl-max"))
    print(f"🚀 正在使用 {vision_model} 解析图像: {image_path} ...")
    base64_image = encode_image(image_path)
    
    system_prompt = """
    You are an expert electrical engineering parser. Your task is to analyze the provided circuit diagram image and extract its topological structure strictly into a SPICE netlist format.
    
    Rules for SPICE generation:
    1. The ground node must be named '0'.
    2. Batteries are labeled starting with 'V' (e.g., V1, V2). Assume default 1.5V if not specified.
    3. Resistors/Bulbs are labeled starting with 'R' (e.g., R1, R2). Assume default 10Ohm if not specified.
    4. Switches are treated as 0.001Ohm resistors if closed, or omitted if open.
    
    Output format: You MUST return ONLY a valid JSON object with two keys:
    - "netlist": A string containing the multiline SPICE netlist.
    - "components": A list of dictionaries detailing the identified components.
    """
    
    user_prompt = "Parse this exact circuit diagram into the requested JSON format."

    try:
        response = client.chat.completions.create(
            model=vision_model,  # 视觉模型可由环境变量覆盖
            messages=[
                {"role": "system", "content": system_prompt},
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": user_prompt},
                        {
                            "type": "image_url",
                            "image_url": {
                                "url": f"data:image/jpeg;base64,{base64_image}"
                            }
                        }
                    ]
                }
            ],
            response_format={ "type": "json_object" }, 
            temperature=0.1 
        )
        
        return json.loads(response.choices[0].message.content)

    except Exception as e:
        print(f"❌ API 调用失败: {e}")
        return None

# ================= 测试入口 =================
if __name__ == "__main__":
    # 确保你已经把 Circuit 3 的截图传到了这个路径下
    test_img = "data/test_c3.png" 
    
    result = extract_netlist_from_image(test_img)
    if result:
        print("\n✅ 解析成功！提取到的结果如下：\n")
        print(json.dumps(result, indent=2, ensure_ascii=False))