export const learningSteps = [
  { title: "独立观察", subtitle: "先留下自己的判断", icon: "eye" },
  { title: "记录疑点", subtitle: "把感觉变成证据", icon: "scan" },
  { title: "对照修正", subtitle: "追问每一处变化", icon: "compare" },
  { title: "解释与迁移", subtitle: "用自己的话说清楚", icon: "book" },
] as const;

export const originalFrames = [1, 2, 3, 4].map((number) => ({
  src: `/module-assets/chemistry/original-0${number}.png`,
  label: ["起始画面", "变化片段", "反应后段", "结束画面"][number - 1],
  alt: `原始生成材料关键帧 ${number}：烧杯内的蓝色液体`,
}));

export const referenceFrames = [1, 2, 3, 4].map((number) => ({
  src: `/module-assets/chemistry/reference-0${number}.png`,
  label: ["局部出现", "向下扩展", "絮状增多", "后续变化"][number - 1],
  alt: `反应参考图片 ${number}：试管内蓝色絮状沉淀的形态变化`,
}));

export const evidenceDimensions = [
  { id: "order", name: "事件顺序", question: "先接触，还是先出现沉淀？", rule: "试剂接触与混合，是沉淀形成的前提。", reference: "先定位接触，再判断固体首次出现的时刻。仅凭接触后的图片，不能确定接触前是否已有沉淀。" },
  { id: "origin", name: "空间起源", question: "新现象最初出现在哪里？", rule: "关注两种溶液接触与局部混合的区域。", reference: "参考图中的蓝色絮状物集中出现在液面附近，并向下扩展。容器不同本身不代表科学错误。" },
  { id: "appearance", name: "现象属性", question: "蓝色液体，还是蓝色固体？", rule: "Cu(OH)₂ 是蓝色絮状沉淀；蓝色本身不是充分证据。", reference: "比较均匀液体与絮状、云团状固体的形态差异。CuSO₄ 溶液本身也呈蓝色。" },
  { id: "progress", name: "反应进程", question: "变化是否连续、有依据？", rule: "结合连续画面观察沉淀的形成与扩展。", reference: "图片可帮助比较形态，但若要判断完整的时间连续性，还需要查看连续影像。" },
] as const;

export type DimensionId = (typeof evidenceDimensions)[number]["id"];
export type Observation = { id: string; frame: number; dimension: DimensionId; note: string };
export type LearningDraft = {
  step: number;
  frame: number;
  prediction: number | null;
  observation: string;
  annotations: Observation[];
  claim: string;
  evidence: string;
  reasoning: string;
  transfer: number | null;
  transferChecked: boolean;
};

export function freshDraft(): LearningDraft {
  return { step: 0, frame: 1, prediction: null, observation: "", annotations: [], claim: "", evidence: "", reasoning: "", transfer: null, transferChecked: false };
}

export const predictionOptions = [
  "看见蓝色，就能确定生成了沉淀",
  "还要寻找新固体，并核对试剂接触过程",
  "只要画面足够逼真，就说明反应正确",
] as const;
