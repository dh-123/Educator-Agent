export const TEMPLATE_ID = "cuso4_naoh" as const;
export const knowledgeIds = ["phenomenon", "sequence", "ions", "evidence"] as const;
export type KnowledgeId = typeof knowledgeIds[number];

export const knowledge = {
  phenomenon: { name: "现象识别", fact: "硫酸铜溶液本身呈蓝色；氢氧化铜是蓝色絮状沉淀。仅凭蓝色不能确定生成了新固体。" },
  sequence: { name: "反应顺序", fact: "本课情境中，两种试剂接触、混合是新沉淀形成的前提。没有接触前影像，不能确定沉淀是否提前出现。" },
  ions: { name: "离子反应", fact: "净离子方程式为 Cu²⁺ + 2OH⁻ → Cu(OH)₂↓；Na⁺ 与 SO₄²⁻ 是旁观离子。铜离子与氢氧根离子数之比为 1:2。" },
  evidence: { name: "证据推理", fact: "视觉逼真不保证化学正确。应比较事件顺序、空间起源、现象属性、反应进程；材料缺失时应保留判断。" },
} satisfies Record<KnowledgeId, {name: string; fact: string}>;

export const reaction = {
  id: TEMPLATE_ID,
  title: "硫酸铜与氢氧化钠反应",
  equation: "CuSO₄ + 2NaOH → Cu(OH)₂↓ + Na₂SO₄",
  conditions: "常温水溶液，不加热；将少量氢氧化钠溶液逐滴加入硫酸铜溶液。",
  initialState: "烧杯中为蓝色硫酸铜溶液，滴管中为无色氢氧化钠溶液；液滴尚未接触液面，尚无本次反应生成的沉淀。",
  initialImagePrompt: "Realistic chemistry laboratory, fixed front camera, transparent beaker containing clear blue copper sulfate aqueous solution, a dropper with colorless sodium hydroxide solution above the beaker, reagents have not yet contacted, no precipitate, no solid, no bubbles, no flame, plain background. Do not depict the reaction product in this initial frame.",
  // Existing frames are independent teaching materials, not a paired model output.
  materials: [
    { id: "original", name: "原始生成图片", evidence: "已有生成材料中的蓝色液体；没有完整首次接触影像，不能据此断言出现顺序。" },
    { id: "reference", name: "反应参考图片", evidence: "独立实验的蓝色絮状物参考；与原始材料不是同次实验，也不代表同号帧是相同时刻。" },
  ],
};

export type LearningPlan = {
  id: string;
  templateId: typeof TEMPLATE_ID;
  request: string;
  goal: string;
  source: "model" | "catalog";
  reaction: typeof reaction;
};

export function explicitlyMatchesReaction(input: string): boolean {
  const normalized = input.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  return /硫酸铜|cuso4/.test(normalized) && /氢氧化钠|naoh/.test(normalized);
}
