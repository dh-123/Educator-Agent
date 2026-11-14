import "server-only";
import OpenAI from "openai";
import { z } from "zod";

export class ChemistryError extends Error {
  constructor(public code: string, message: string, public status = 502) { super(message); }
}

export function isModelConfigured() { return Boolean(process.env.TEXTBOOK_API_KEY?.trim()); }

export async function generateObject<T>(schema: z.ZodType<T>, purpose: "plan" | "questions" | "grade", system: string, input: unknown): Promise<T> {
  const apiKey = process.env.TEXTBOOK_API_KEY?.trim();
  if (!apiKey) throw new ChemistryError("CONFIG_MISSING", "学习模型尚未连接，可以先使用本课方案和精选练习。", 503);
  const baseURL = process.env.TEXTBOOK_API_BASE_URL?.trim() || "https://ai.apizn.com/v1";
  const model = purpose === "plan" ? (process.env.TEXTBOOK_PLAN_MODEL || "gpt-6.1-terra") : (process.env.TEXTBOOK_TUTOR_MODEL || "gpt-6.1-sol");
  const client = new OpenAI({ apiKey, baseURL, timeout: 55_000, maxRetries: 0,
    fetch: (url, options) => fetch(url, { ...options, redirect: "error" }),
  });
  const jsonSchema = z.toJSONSchema(schema);
  delete jsonSchema.$schema;
  try {
    const result = await client.chat.completions.create({
      model, messages: [{ role: "system", content: system + (process.env.TEXTBOOK_JSON_MODE === "json_object" ? `\n严格按照此JSON Schema返回JSON对象：${JSON.stringify(jsonSchema)}` : "") }, { role: "user", content: JSON.stringify(input) }],
      max_completion_tokens: purpose === "questions" ? 6000 : 2000,
      response_format: process.env.TEXTBOOK_JSON_MODE === "json_object" ? { type: "json_object" } : {
        type: "json_schema", json_schema: { name: `chemistry_${purpose}`, strict: true, schema: jsonSchema },
      },
    });
    const choice = result.choices[0];
    if (!choice || choice.finish_reason !== "stop" || choice.message.refusal || !choice.message.content) {
      throw new ChemistryError("INCOMPLETE_OUTPUT", "模型未能完整返回内容，请稍后重试。");
    }
    return schema.parse(JSON.parse(choice.message.content));
  } catch (error) {
    if (error instanceof ChemistryError) throw error;
    if (error instanceof OpenAI.APIError) {
      if (error.status === 429) throw new ChemistryError("PROVIDER_LIMIT", "模型服务繁忙或额度不足，请稍后重试。");
      if (error.status === 400) throw new ChemistryError("PROVIDER_CONFIGURATION", "模型接口不支持当前请求格式，请检查服务端模型及结构化输出配置。");
    }
    // Never return provider errors verbatim: they can contain headers, URLs or credentials.
    throw new ChemistryError("MODEL_UNAVAILABLE", "学习模型暂时无法完成请求。你的观察和作答仍会保留，请稍后重试。");
  }
}
