import "server-only";
import OpenAI from "openai";
import { createHash } from "node:crypto";
import { createDerivationService } from "./derivation-service";
import type { DerivationRequest } from "../domain/derivation";
import { getPrediction } from "../domain/learning";

const derive = createDerivationService(async (request, evidence) => {
  const prediction = getPrediction(request.model, evidence);
  const selected = request.focus === "prediction" && request.prediction !== undefined ? prediction?.options[request.prediction] : undefined;
  const client = new OpenAI({ apiKey: process.env.DEEPSEEK_API_KEY!.trim(),
    baseURL: process.env.MECHANICS_LLM_BASE_URL?.trim() || "https://api.deepseek.com", timeout: 30_000, maxRetries: 0 });
  const completion = await client.chat.completions.create({
    model: process.env.MECHANICS_LLM_MODEL?.trim() || process.env.DEEPSEEK_MODEL?.trim() || "deepseek-flash",
    max_tokens: 1000,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: `你是中学力学教师。依据给定的确定性求解器结果生成简短、清晰、可核验的教学解析，使用简体中文。
只输出 JSON：{"overview":"一句话解题思路","steps":[{"step":1,"explanation":"说明本步为何使用该规律"}],"pitfall":"一个最相关的易错点"}。
steps 必须与 causalChain 的序号和数量完全一致，不增删步骤。每步最多两句、建议40字内，全文建议300字内。
公式和数值由页面直接展示，不重复抄写公式、代入计算或答案。解释不要引入新数值、额外条件或未经支持的结论。
仅解释当前参数下的理想模型；静止分支不得声称加速。滑轮默认从静止释放；弹簧为无阻尼模型；碰撞为光滑水平面上一维碰撞。
输入没有仿真观测数据，不得声称观察到动画、验证了实测结果。若提供 predictionFocus，解释学生所选预测与正确结论的关系，并增加 coachingQuestion 字段：围绕学生所选答案提出一句可用当前条件回答的引导问题，问题中不要直接给出答案。学生预测不是物理事实，不得迎合错误判断。不要寒暄、重复题意、输出内部思考过程或其他字段。` },
      { role: "user", content: JSON.stringify({ model: request.model, parameters: request.parameters, answer: evidence.answer, causalChain: evidence.causalChain, conditions: evidence.conditions,
        predictionFocus: selected ? { question: prediction?.question, selected: selected.label, correct: selected.correct === true, misconception: selected.correct ? undefined : selected.misconception } : undefined }) },
    ],
  });
  const choice = completion.choices[0];
  if (choice?.finish_reason !== "stop" || !choice.message.content) throw new Error("INVALID_OUTPUT");
  return JSON.parse(choice.message.content);
});

export async function generateDerivation(request: DerivationRequest) {
  const key = process.env.DEEPSEEK_API_KEY?.trim();
  if (!key) throw new Error("NOT_CONFIGURED");
  const configuration = createHash("sha256").update(JSON.stringify([key, process.env.MECHANICS_LLM_BASE_URL,
    process.env.MECHANICS_LLM_MODEL, process.env.DEEPSEEK_MODEL, "v3"])).digest("hex");
  return derive(request, configuration);
}
