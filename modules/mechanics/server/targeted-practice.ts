import { z } from "zod";
import { inclineMisconceptions, type InclineMisconception } from "../domain/incline-guidance";

export const targetedPracticeSchema = z.enum([inclineMisconceptions.threshold, inclineMisconceptions.force]);

const staticParameters = z.object({
  gravityComponent: z.number().int().min(5).max(35),
  maxStaticFriction: z.number().int().min(5).max(35),
}).strict().refine((item) => Math.abs(item.gravityComponent - item.maxStaticFriction) >= 2);

const forceParameters = z.object({
  massA: z.number().int().min(1).max(5),
  massB: z.number().int().min(1).max(5),
  forceA: z.number().int().min(1).max(24),
  forceB: z.number().int().min(1).max(24),
}).strict().refine((item) => item.massA !== item.massB && item.forceA !== item.forceB);

export function targetedPracticePrompt(target: InclineMisconception) {
  const parameters = target === inclineMisconceptions.threshold
    ? '{"gravityComponent":整数,"maxStaticFriction":整数}，数值为 5 到 35 N，二者至少相差 2 N。'
    : '{"massA":整数,"massB":整数,"forceA":整数,"forceB":整数}，两物体质量为 1 到 5 kg，沿面合力为 1 到 24 N，两质量及两合力分别不同。';
  return `为中学力学知识点 ${target} 设计一道新变式题的条件。仅输出 JSON 参数对象 ${parameters} 服务器负责生成题面、选项与答案。尽量避开已练及已缓存题目中的数值组合。`;
}

export function verifyTargetedQuestion(target: InclineMisconception, proposal: unknown) {
  if (target === inclineMisconceptions.threshold) {
    const { gravityComponent: gravity, maxStaticFriction: friction } = staticParameters.parse(proposal);
    const slides = gravity > friction;
    return {
      prompt: `箱子从静止放在斜坡上。沿斜坡向下的重力分量是 ${gravity} N，最大静摩擦力是 ${friction} N，滑动摩擦力不超过最大静摩擦力。松手后，箱子会怎样？`,
      hint: "比较维持静止所需的摩擦力与最大静摩擦力。",
      options: ["加速下滑", "保持静止", "沿斜面向上滑", "匀速下滑"],
      answerIndex: slides ? 0 : 1,
      explanation: slides
        ? `${gravity} N 大于最大静摩擦力 ${friction} N。静摩擦不足以使箱子保持平衡，箱子从静止开始下滑。`
        : `${gravity} N 小于最大静摩擦力 ${friction} N。静摩擦可取 ${gravity} N 来平衡沿面重力分量，箱子保持静止。`,
      misconceptionLabels: [slides ? null : "忽略静摩擦能维持平衡", slides ? "未比较静摩擦上限" : null, "误判沿面合力方向", "混淆静止与匀速运动"],
    };
  }
  const { massA, massB, forceA, forceB } = forceParameters.parse(proposal);
  const comparison = forceA * massB - forceB * massA;
  const answerIndex = comparison === 0 ? 1 : comparison > 0 ? 0 : 2;
  return {
    prompt: `甲、乙两个滑块均沿斜面向下运动。甲的质量为 ${massA} kg、沿斜面向下的合力为 ${forceA} N；乙的质量为 ${massB} kg、沿斜面向下的合力为 ${forceB} N。谁的加速度更大？`,
    hint: "分别计算两组的沿面合力与质量之比。",
    options: ["甲更大", "两者相同", "乙更大", "两者的加速度都为零"],
    answerIndex,
    explanation: `由牛顿第二定律，甲的加速度为 ${forceA}/${massA} m/s²，乙为 ${forceB}/${massB} m/s²。${["甲更大", "两者相同", "乙更大"][answerIndex]}，方向均沿斜面向下。`,
    misconceptionLabels: ["未分别比较合力与质量的比值", "未核算两个比值是否相等", "仅凭质量或合力大小判断", "忽略了沿面非零合力"].map((label, index) => index === answerIndex ? null : label),
  };
}
