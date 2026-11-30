import type { LearningEvent, LearningEventInput } from "@/modules/workspace-contracts";
import { solveCollision, solveIncline, solvePulley, solveSpring } from "../domain/solver";
import { inclineMisconceptions, type InclineMisconception } from "../domain/incline-guidance";

export type PracticeStage = "concept" | "application" | "transfer";
export type MechanicsPracticeQuestion = {
  id: string;
  source?: "ai" | "curated";
  questionSlotId?: string;
  questionSlotNumber?: number;
  slotAttempt?: number;
  knowledgeId: string;
  stage: PracticeStage;
  practiceRound?: number;
  prompt: string;
  hint: string;
  options: string[];
  answerIndex: number;
  explanation: string;
  misconceptionIds: Array<string | undefined>;
  misconceptionLabels: Array<string | undefined>;
};

export function getPracticeEventMetadata(question: MechanicsPracticeQuestion): Pick<LearningEventInput, "questionId" | "questionSlotId" | "practiceRound"> {
  return {
    questionId: question.id,
    questionSlotId: question.questionSlotId ?? question.id,
    practiceRound: question.practiceRound,
  };
}

export function getInclineCheckQuestion(misconception: InclineMisconception, variant = false): MechanicsPracticeQuestion {
  const threshold = misconception === inclineMisconceptions.threshold;
  return {
    id: (threshold ? "incline-check-static-friction" : "incline-check-force-and-mass") + (variant ? "-v2" : ""),
    knowledgeId: "incline.prediction",
    stage: "concept",
    prompt: threshold
      ? variant ? "一个箱子从静止放在斜坡上。沿斜坡向下的重力分量为 18 N，最大静摩擦力为 14 N。松手后，箱子会怎样？" : "一个箱子从静止放在斜坡上。沿斜坡向下的重力分量为 12 N，最大静摩擦力为 15 N。松手后，箱子会怎样？"
      : variant ? "两个滑块都沿斜面向下运动。甲的质量为 2 kg、沿面合力为 6 N；乙的质量为 4 kg、沿面合力为 8 N。比较两者的加速度。" : "两个滑块沿同一斜面向下运动。甲的质量为 1 kg、沿面合力为 2 N；乙的质量为 3 kg、沿面合力为 6 N。比较两者的加速度。",
    hint: threshold ? "比较维持静止所需的摩擦力与最大静摩擦力。" : "分别用各自的沿面合力除以质量。",
    options: threshold ? ["加速下滑", "保持静止", "沿斜面向上滑", "匀速下滑"] : ["甲更大", "两者相同", "乙更大", "两者都为零"],
    answerIndex: variant ? 0 : 1,
    explanation: variant
      ? threshold ? "18 N 大于最大静摩擦力 14 N，静摩擦不足以维持平衡，箱子开始下滑。" : "甲的加速度为 3 m/s²，乙为 2 m/s²，所以甲更大。"
      : threshold ? "箱子保持静止。静摩擦力可取 12 N 来平衡重力分量，且尚未达到上限 15 N。" : "两者加速度都为 2 m/s²，方向均沿斜面向下。合力大并不保证加速度大，还要看质量。",
    misconceptionIds: variant ? [undefined, misconception, misconception, misconception] : [misconception, undefined, misconception, misconception],
    misconceptionLabels: variant
      ? [undefined, threshold ? "未比较静摩擦上限" : "未分别计算合力与质量的比值", "误判沿面运动", "混淆静止与匀速运动"]
      : threshold
      ? ["忽略静摩擦的平衡条件", undefined, "把最大静摩擦力当成了实际摩擦力", "忽略物体从静止释放的条件"]
      : ["未分别计算合力与质量的比值", undefined, "仅比较合力大小", "把非零合力理解为受力平衡"],
  };
}

const stageOrder: PracticeStage[] = ["concept", "application", "transfer"];
const REVIEW_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
const baseQuestions: Record<string, Record<"concept" | "transfer", MechanicsPracticeQuestion>> = {
  "incline.prediction": {
    concept: {
      id: "incline-concept-01", knowledgeId: "incline.prediction", stage: "concept",
      prompt: "物体正在沿斜面向下运动，若合力沿斜面向下，它接下来的运动如何变化？",
      hint: "先判断加速度方向，再比较加速度与速度方向。",
      options: ["沿斜面减速下滑", "沿斜面加速下滑", "立刻静止", "改为沿斜面上滑"], answerIndex: 1,
      explanation: "合力方向决定加速度方向。加速度与速度同向时，速度大小增加。",
      misconceptionIds: ["incline.motion-needs-force", undefined, "incline.force-stops-motion", "incline.force-motion-direction"],
      misconceptionLabels: ["把力当成维持运动的原因", undefined, "认为受力变化会让物体立即停止", "混淆合力方向与速度方向"],
    },
    transfer: {
      id: "incline-transfer-01", knowledgeId: "incline.prediction", stage: "transfer",
      prompt: "滑块已向下运动。把斜面变得更光滑后，判断加速度和速度的变化。",
      hint: "比较沿斜面向下的重力分力与摩擦力。",
      options: ["加速度减小，滑块仍可能继续下滑", "加速度增大，滑块继续加速下滑", "滑块立即停止", "速度方向立即反转"], answerIndex: 1,
      explanation: "减小摩擦会增大沿斜面向下的合力，因此加速度增大；运动状态不会因摩擦减小而瞬间停止。",
      misconceptionIds: ["incline.friction-acceleration", undefined, "incline.force-stops-motion", "incline.force-motion-direction"],
      misconceptionLabels: ["忽略摩擦变化对合力的影响", undefined, "认为物体会立即停止", "把加速度方向当成速度方向"],
    },
  },
  "pulley.prediction": {
    concept: {
      id: "pulley-concept-01", knowledgeId: "pulley.prediction", stage: "concept",
      prompt: "悬挂物正在向下加速，绳张力 T 与它的重力 mg 相比如何？",
      hint: "对悬挂物列竖直方向的牛顿第二定律。",
      options: ["T = mg", "T < mg", "T > mg", "无法判断"], answerIndex: 1,
      explanation: "向下加速表示合力向下，因此 mg − T = ma > 0，故 T < mg。",
      misconceptionIds: ["pulley.tension-equals-weight", undefined, "pulley.tension-exceeds-weight", "pulley.ignore-acceleration"],
      misconceptionLabels: ["认为张力始终等于重力", undefined, "认为加速时张力大于重力", "没有根据加速度方向判断合力"],
    },
    transfer: {
      id: "pulley-transfer-01", knowledgeId: "pulley.prediction", stage: "transfer",
      prompt: "桌面滑块与悬挂物组成系统。增大桌面摩擦后，系统加速度通常如何变化？",
      hint: "摩擦力与外部驱动力方向相反；质量不变时比较合力。",
      options: ["增大", "减小，达到静摩擦阈值时可为零", "保持不变", "方向必定反转"], answerIndex: 1,
      explanation: "增大反向摩擦会减小系统合力，因此加速度减小；若静摩擦足以平衡拉力，系统可保持静止。",
      misconceptionIds: ["pulley.friction-direction", undefined, "pulley.force-independent-acceleration", "pulley.acceleration-reversal"],
      misconceptionLabels: ["忽略摩擦方向", undefined, "认为加速度与合力无关", "把加速度大小变化误认为方向反转"],
    },
  },
  "collision.prediction": {
    concept: {
      id: "collision-concept-01", knowledgeId: "collision.prediction", stage: "concept",
      prompt: "两车发生完全非弹性碰撞并粘在一起。忽略外力冲量，哪些量守恒？",
      hint: "分别判断系统动量与机械能，二者守恒条件不同。",
      options: ["总动量守恒，系统动能不守恒", "总动量和动能都守恒", "动量不守恒，动能守恒", "二者都不守恒"], answerIndex: 0,
      explanation: "系统所受外力冲量可忽略时总动量守恒；完全非弹性碰撞中部分动能转化为内能。",
      misconceptionIds: [undefined, "collision.momentum-energy-confusion", "collision.energy-only", "collision.no-conservation"],
      misconceptionLabels: [undefined, "混淆动量守恒与动能守恒", "误认为动能守恒而动量不守恒", "忽略系统动量守恒条件"],
    },
    transfer: {
      id: "collision-transfer-01", knowledgeId: "collision.prediction", stage: "transfer",
      prompt: "碰撞系统的总动量守恒，但碰撞后总动能减少。减少的动能主要去了哪里？",
      hint: "考虑形变、发热和声音等非机械能形式。",
      options: ["消失了", "转化为内能、形变能等", "转化成系统总动量", "一定全部变成声能"], answerIndex: 1,
      explanation: "能量不会消失。非弹性碰撞中部分机械能转化为内能、形变等其他能量形式。",
      misconceptionIds: ["collision.energy-disappears", undefined, "collision.momentum-energy-confusion", "collision.energy-sound-only"],
      misconceptionLabels: ["认为能量消失", undefined, "混淆能量与动量", "把能量转化局限为单一形式"],
    },
  },
  "spring.prediction": {
    concept: {
      id: "spring-concept-01", knowledgeId: "spring.prediction", stage: "concept",
      prompt: "理想弹簧振子经过平衡位置时，动能和弹性势能分别如何？",
      hint: "平衡位置处位移为零，速度大小达到最大。",
      options: ["动能最大，弹性势能最小", "动能最小，弹性势能最大", "两者都最大", "两者都为零"], answerIndex: 0,
      explanation: "平衡位置处速度最大，动能最大；相对平衡位置的形变量为零，弹性势能最小。",
      misconceptionIds: [undefined, "spring.equilibrium-energy-reversed", "spring.energy-both-max", "spring.energy-both-zero"],
      misconceptionLabels: [undefined, "混淆平衡位置与最大位移处", "认为动能和弹性势能能同时最大", "认为平衡位置处没有能量"],
    },
    transfer: {
      id: "spring-transfer-01", knowledgeId: "spring.prediction", stage: "transfer",
      prompt: "不计阻力，将振子振幅增大。系统总机械能如何变化？",
      hint: "在最大位移处速度为零，弹性势能可表示总机械能。",
      options: ["不变", "增大", "减小", "变为零"], answerIndex: 1,
      explanation: "最大位移处总机械能为 1/2 kA²。振幅 A 增大时，总机械能增大。",
      misconceptionIds: ["spring.energy-independent-amplitude", undefined, "spring.amplitude-energy-reversed", "spring.energy-zero"],
      misconceptionLabels: ["认为能量与振幅无关", undefined, "误判振幅与机械能关系", "混淆平衡位置能量与总能量"],
    },
  },
};

function varyWithin(value: number, delta: number, min: number, max: number) {
  if (value + delta <= max) return value + delta;
  if (value - delta >= min) return value - delta;
  return value;
}

function extraQuestion(id: string, knowledgeId: string, stage: "concept" | "transfer", prompt: string, hint: string, options: string[], answerIndex: number, explanation: string, misconceptions: Array<string | undefined>): MechanicsPracticeQuestion {
  return {
    id, knowledgeId, stage, prompt, hint, options, answerIndex, explanation,
    misconceptionIds: misconceptions.map((label, index) => label ? `${knowledgeId}.${id}.option-${index}` : undefined),
    misconceptionLabels: misconceptions,
  };
}

const extraQuestions: Record<string, Record<"concept" | "transfer", MechanicsPracticeQuestion[]>> = {
  "incline.prediction": {
    concept: [
      extraQuestion("incline-concept-02", "incline.prediction", "concept", "水平冰面上，冰球被轻推后继续滑行。手离开后，冰球还需要持续受到推力才能运动吗？", "区分维持运动的速度与改变运动的合力。", ["需要，否则立即停下", "不需要；合力为零时可保持匀速", "需要与速度同向的力", "只要运动就必有加速度"], 1, "合力决定加速度，不决定物体能否继续保持已有速度。忽略阻力时，合力为零可保持匀速运动。", ["把力当作维持运动的原因", undefined, "把速度方向当成合力方向", "混淆运动与加速"]),
      extraQuestion("incline-concept-03", "incline.prediction", "concept", "滑块沿斜面向下运动，但此刻加速度沿斜面向上。滑块的速度大小怎样变化？", "速度看运动方向，加速度决定速度变化方向。", ["增大", "减小", "方向立即反转", "保持不变"], 1, "速度向下而加速度向上，二者反向，因此滑块减速；速度不会瞬间反向。", ["混淆加速度方向与速度变化", undefined, "认为速度会立即反向", "把非零加速度误认为匀速"]),
    ],
    transfer: [
      extraQuestion("incline-transfer-02", "incline.prediction", "transfer", "滑块向下滑动时，突然进入一段更粗糙的斜面，且摩擦力大于沿斜面向下的重力分力。它接下来如何运动？", "先判合力方向，再与当前速度方向比较。", ["仍向下运动但减速", "立即向上运动", "立即静止", "向下加速"], 0, "合力沿斜面向上、速度仍向下，滑块先减速。只有继续受到反向加速度足够久，速度才可能变为零并反向。", [undefined, "混淆加速度方向与速度方向", "认为受力变化会让物体立即停止", "忽略合力与摩擦的比较"]),
      extraQuestion("incline-transfer-03", "incline.prediction", "transfer", "同一滑块从静止释放，倾角不变，把表面换成更低摩擦的材料。比较两次下滑的初始加速度。", "沿斜面合力由重力分力减去摩擦力得到。", ["低摩擦时更大", "低摩擦时更小", "两次相同", "低摩擦时必为零"], 0, "降低摩擦会增大沿斜面合力，因此初始加速度增大；是否滑动仍需满足静摩擦判据。", [undefined, "误判摩擦与合力的关系", "忽略摩擦变化", "把低摩擦误当作无合力"]),
    ],
  },
  "pulley.prediction": {
    concept: [
      extraQuestion("pulley-concept-02", "pulley.prediction", "concept", "悬挂物向下加速时，它受到的合力方向如何？", "加速度方向与合力方向一致。", ["向上", "向下", "合力为零", "由速度方向决定"], 1, "由牛顿第二定律，合力方向与加速度方向相同。", ["把绳张力当作合力方向", undefined, "把加速运动误当平衡", "用速度方向代替加速度方向"]),
      extraQuestion("pulley-concept-03", "pulley.prediction", "concept", "桌面滑块和悬挂物组成的系统处于静止。悬挂物所受绳张力与重力有什么关系？", "静止表示悬挂物加速度为零。", ["张力小于重力", "张力等于重力", "张力大于重力", "张力为零"], 1, "悬挂物静止且竖直方向合力为零，因此绳张力等于其重力。", ["误判静止时受力不平衡", undefined, "误判张力方向和大小", "忽略绳子的拉力"]),
    ],
    transfer: [
      extraQuestion("pulley-transfer-02", "pulley.prediction", "transfer", "保持系统质量不变，逐渐增加桌面摩擦。系统原本在运动；摩擦增大后，加速度大小怎样变化？", "摩擦方向与滑动方向相反，比较系统合力。", ["通常减小", "通常增大", "一定不变", "立刻反向"], 0, "反向摩擦增大会减小系统合力，因此加速度大小通常减小；加速度方向要依据合力判断。", [undefined, "误判摩擦对合力的影响", "认为加速度与合力无关", "把加速度变小误认为反向"]),
      extraQuestion("pulley-transfer-03", "pulley.prediction", "transfer", "一台滑轮实验中悬挂物匀速下降。悬挂物受到的合力和张力分别怎样？", "匀速直线运动意味着加速度是多少？", ["合力向下，张力小于重力", "合力为零，张力等于重力", "合力向上，张力大于重力", "合力为零，张力为零"], 1, "匀速下降的加速度为零，合力为零，因此张力与悬挂物重力平衡。", ["把速度方向当合力方向", undefined, "把匀速误认为加速", "忽略张力的平衡作用"]),
    ],
  },
  "collision.prediction": {
    concept: [
      extraQuestion("collision-concept-02", "collision.prediction", "concept", "碰撞过程中，若外力冲量可忽略，系统总动量是否守恒？", "动量守恒的关键条件是系统所受外力冲量。", ["守恒", "只有弹性碰撞才守恒", "一定不守恒", "只有两车质量相等才守恒"], 0, "外力冲量可忽略时，系统总动量守恒，与碰撞是否弹性、两车质量是否相等无关。", [undefined, "混淆动量守恒与动能守恒", "忽略系统边界和外力条件", "把质量相等当作守恒条件"]),
      extraQuestion("collision-concept-03", "collision.prediction", "concept", "完全非弹性碰撞后两物体粘在一起。它们碰后的共同速度应如何求？", "先用动量守恒，再注意碰后两物体速度相同。", ["令碰后速度为零", "用总动量除以总质量", "令碰后动能等于碰前动能", "只取较重物体原速度"], 1, "完全非弹性碰撞中两物体碰后共速；在外力冲量可忽略时，由总动量守恒求共同速度。", ["认为粘连就静止", undefined, "把动能守恒误用于非弹性碰撞", "忽略系统总动量"]),
    ],
    transfer: [
      extraQuestion("collision-transfer-02", "collision.prediction", "transfer", "两车碰撞后粘在一起继续向前运动。即使碰后动能减少，系统总动量仍可能守恒吗？", "判断动量守恒看外力冲量，不看动能是否减少。", ["可能；若外力冲量可忽略则守恒", "不可能，动能减少就代表动量减少", "只有碰后停止才守恒", "只有质量相等才守恒"], 0, "动量与动能守恒条件不同。非弹性碰撞可以动量守恒，同时动能减少。", [undefined, "混淆动量和动能", "误把静止当作守恒条件", "误把质量相等当作守恒条件"]),
      extraQuestion("collision-transfer-03", "collision.prediction", "transfer", "同一碰撞系统的恢复系数从 1 降到 0，通常说明什么？", "恢复系数反映碰撞后的相对分离速度。", ["碰撞越来越接近完全非弹性，动能损失增多", "总动量不再守恒", "碰撞前动能变成零", "外力冲量必定增大"], 0, "恢复系数从 1 降到 0 表示碰撞由弹性趋向完全非弹性；若外力冲量可忽略，总动量仍守恒，但动能损失增多。", [undefined, "把恢复系数与动量守恒混淆", "误判碰撞前状态", "无依据推断外力冲量"]),
    ],
  },
  "spring.prediction": {
    concept: [
      extraQuestion("spring-concept-02", "spring.prediction", "concept", "理想弹簧振子到达最大位移处的瞬间，速度和弹性势能分别怎样？", "转向点处位移最大，物体即将反向。", ["速度为零，弹性势能最大", "速度最大，弹性势能为零", "速度和弹性势能都最大", "速度和弹性势能都为零"], 0, "最大位移处是转向点，瞬时速度为零；弹簧形变量最大，弹性势能最大。", [undefined, "混淆平衡位置与转向点", "认为动能和势能同时最大", "认为转向点没有能量"]),
      extraQuestion("spring-concept-03", "spring.prediction", "concept", "理想弹簧振子从最大位移向平衡位置运动时，动能如何变化？", "弹性势能转化为动能，忽略阻力时总机械能不变。", ["增大", "减小", "保持为零", "先立即变为最大"], 0, "振子向平衡位置运动时速度增大，动能增大；弹性势能相应减小。", [undefined, "误判能量转化方向", "认为转向点后无动能", "误认为速度瞬间达到最大"]),
    ],
    transfer: [
      extraQuestion("spring-transfer-02", "spring.prediction", "transfer", "理想振子经过平衡位置时，弹簧弹力和振子速率分别怎样？", "平衡位置是回复力为零的位置，也是运动速度最大的地方。", ["弹力为零，速率最大", "弹力最大，速率为零", "弹力和速率都为零", "弹力和速率都最大"], 0, "平衡位置处形变量为零，弹簧弹力为零；机械能主要表现为动能，速率最大。", [undefined, "混淆平衡位置与最大位移", "认为零回复力意味着静止", "混淆力大小与速度大小"]),
      extraQuestion("spring-transfer-03", "spring.prediction", "transfer", "把同一振子的振幅增大一倍，劲度系数和质量不变，最大速率怎样变化？", "使用 vₘₐₓ = A√(k/m)，固定 k 和 m 后看 A 的影响。", ["增大一倍", "增大两倍", "不变", "减小一半"], 0, "最大速率与振幅成正比。劲度系数和质量不变时，振幅增大一倍，最大速率也增大一倍。", [undefined, "混淆线性和平方关系", "忽略振幅对最大速率的影响", "误判正比关系"]),
    ],
  },
};

function makeApplicationQuestion(knowledgeId: string, parameters: Record<string, number>, variantIndex = 0): MechanicsPracticeQuestion | undefined {
  if (knowledgeId === "incline.prediction") {
    const thetaBase = parameters.theta ?? 30;
    const mu = parameters.mu ?? 0.2;
    const staticBase = parameters.muStatic ?? 0.25;
    const thetaDeg = variantIndex % 3 === 1 ? varyWithin(thetaBase, 5, 5, 60) : variantIndex % 3 === 2 ? varyWithin(thetaBase, 10, 5, 60) : thetaBase;
    const muStatic = Math.max(mu, Math.min(0.8, staticBase));
    const result = solveIncline({ thetaDeg, mu, muStatic, mass: parameters.mass ?? 2 });
    const sliding = result.answer.sliding === 1;
    return {
      id: `incline-application-${variantIndex}`, knowledgeId, stage: "application",
      prompt: `当前斜面倾角 ${thetaDeg}°、静摩擦系数 ${muStatic.toFixed(2)}。滑块从静止释放后会怎样？`,
      hint: "比较 sinθ 与 μₛcosθ，先判断静摩擦能否维持平衡。",
      options: ["保持静止", "沿斜面向下加速", "沿斜面向上加速", "匀速下滑"], answerIndex: sliding ? 1 : 0,
      explanation: sliding ? "求解器判断 sinθ > μₛcosθ，静摩擦不足以平衡沿斜面重力，滑块开始下滑并加速。" : "求解器判断 sinθ ≤ μₛcosθ，静摩擦足以平衡沿斜面重力，滑块保持静止。",
      misconceptionIds: sliding ? ["incline.static-friction-threshold", undefined, "incline.force-motion-direction", "incline.motion-without-net-force"] : [undefined, "incline.static-friction-threshold", "incline.force-motion-direction", "incline.static-means-constant-speed"],
      misconceptionLabels: sliding ? ["忽略最大静摩擦条件", undefined, "混淆合力与运动方向", "忽略静止释放时的合力判断"] : [undefined, "忽略最大静摩擦条件", "混淆合力与运动方向", "把静止和匀速混为一谈"],
    };
  }
  if (knowledgeId === "pulley.prediction") {
    const mBBase = parameters.mB ?? 2;
    const muBase = parameters.mu ?? 0.1;
    const mA = variantIndex % 3 === 2 ? varyWithin(parameters.mA ?? 2, 0.5, 0.5, 5) : parameters.mA ?? 2;
    const mB = variantIndex % 3 === 1 ? varyWithin(mBBase, 0.5, 0.5, 5) : variantIndex % 3 === 2 ? varyWithin(mBBase, -0.5, 0.5, 5) : mBBase;
    const mu = variantIndex % 3 === 1 ? varyWithin(muBase, 0.1, 0, 0.6) : variantIndex % 3 === 2 ? varyWithin(muBase, -0.1, 0, 0.6) : muBase;
    const result = solvePulley({ mA, mB, mu });
    const moving = result.answer.moving === 1;
    return {
      id: `pulley-application-${variantIndex}`, knowledgeId, stage: "application",
      prompt: `当前桌面滑块 ${mA} kg、悬挂物 ${mB} kg、摩擦系数 ${mu.toFixed(2)}。从静止释放后系统会怎样？`,
      hint: "比较悬挂物重力与系统可提供的摩擦阻力，再看合力是否为零。",
      options: ["保持静止", "开始运动并产生加速度", "必定匀速运动", "无法由这些条件判断"], answerIndex: moving ? 1 : 0,
      explanation: moving ? "求解器判断驱动力大于可平衡的摩擦阻力，系统释放后产生加速度。" : "求解器判断静摩擦足以平衡悬挂物的牵引，系统保持静止。",
      misconceptionIds: moving ? ["pulley.friction-threshold", undefined, "pulley.force-constant-speed", "pulley.parameters-insufficient" ] : [undefined, "pulley.friction-threshold", "pulley.force-constant-speed", "pulley.parameters-insufficient"],
      misconceptionLabels: moving ? ["忽略静摩擦阈值", undefined, "把受合力误认为匀速", "忽略模型已给定质量和摩擦条件"] : [undefined, "忽略静摩擦阈值", "把静止和匀速混为一谈", "忽略模型已给定质量和摩擦条件"],
    };
  }
  if (knowledgeId === "collision.prediction") {
    const eBase = parameters.e === 1 ? 1 : 0;
    const e = variantIndex % 3 === 1 ? 1 - eBase : eBase;
    const v0 = variantIndex % 3 === 2 ? varyWithin(parameters.v0 ?? 3, 0.5, 1, 5) : parameters.v0 ?? 3;
    const result = solveCollision({ m1: parameters.m1 ?? 2, m2: parameters.m2 ?? 2, v0, e });
    const energyConserved = Math.abs(result.answer.keBefore - result.answer.keAfter) < 1e-6;
    return {
      id: `collision-application-${variantIndex}`, knowledgeId, stage: "application",
      prompt: `当前恢复系数 e = ${e}，入射速度 ${v0.toFixed(1)} m/s。碰撞前后系统总动能是否守恒？`,
      hint: "结合恢复系数判断碰撞类型，再区分动量守恒与动能守恒。",
      options: ["守恒", "不守恒，部分机械能转化为其他能量", "动量也一定不守恒", "动能全部变为零"], answerIndex: energyConserved ? 0 : 1,
      explanation: energyConserved ? "求解器计算碰撞前后动能相等；理想弹性碰撞中动能守恒。" : "求解器计算碰撞前后动能不相等；非弹性碰撞中部分机械能转化为其他形式。",
      misconceptionIds: energyConserved ? [undefined, "collision.energy-loss-in-elastic", "collision.momentum-energy-confusion", "collision.energy-zero"] : ["collision.energy-loss-ignored", undefined, "collision.momentum-energy-confusion", "collision.energy-zero"],
      misconceptionLabels: energyConserved ? [undefined, "误认为弹性碰撞动能损失", "混淆动量与动能守恒", "认为动能全部归零"] : ["忽略非弹性碰撞的动能损失", undefined, "混淆动量与动能守恒", "认为动能全部归零"],
    };
  }
  if (knowledgeId === "spring.prediction") {
    const kBase = parameters.k ?? 50;
    const mass = parameters.mass ?? 0.5;
    const amplitudeBase = parameters.amplitude ?? 0.1;
    const k = variantIndex % 3 === 1 ? varyWithin(kBase, 10, 10, 200) : kBase;
    const amplitude = variantIndex % 3 === 2 ? varyWithin(amplitudeBase, 0.02, 0.02, 0.2) : amplitudeBase;
    const result = solveSpring({ k, mass, amplitude });
    return {
      id: `spring-application-${variantIndex}`, knowledgeId, stage: "application",
      prompt: `当前劲度系数 ${k} N/m、振幅 ${amplitude.toFixed(2)} m。振子经过平衡位置时的最大速率约为多少？`,
      hint: "求解器使用 ω = √(k/m)，并由 vₘₐₓ = ωA 求最大速率。",
      options: [result.answer.vMax.toFixed(2), (result.answer.vMax * 0.5).toFixed(2), (result.answer.vMax * 2).toFixed(2), "0"].map((value) => `${value} m/s`), answerIndex: 0,
      explanation: `由 vₘₐₓ = ωA = A√(k/m)，代入当前条件得约 ${result.answer.vMax.toFixed(2)} m/s。`,
      misconceptionIds: [undefined, "spring.amplitude-speed", "spring.frequency-speed", "spring.equilibrium-speed-zero"],
      misconceptionLabels: [undefined, "误把振幅与速度关系减半", "混淆劲度系数、质量与角频率关系", "误认为平衡位置速度为零"],
    };
  }
  return undefined;
}

function getStageQuestionSet(knowledgeId: string, stage: PracticeStage, parameters: Record<string, number>, variant: number) {
  if (stage === "application") return makeApplicationQuestion(knowledgeId, parameters, variant);
  const base = baseQuestions[knowledgeId]?.[stage];
  const extras = extraQuestions[knowledgeId]?.[stage] ?? [];
  return [base, ...extras][variant];
}

export function getCuratedPracticeQuestions(knowledgeId: string, stage: PracticeStage, parameters: Record<string, number>): MechanicsPracticeQuestion[] {
  return [1, 2, 0].flatMap((variant) => {
    const question = getStageQuestionSet(knowledgeId, stage, parameters, variant);
    return question ? [question] : [];
  });
}

function retryVariant(question: MechanicsPracticeQuestion, attempt: number): MechanicsPracticeQuestion {
  const shift = (attempt % (question.options.length - 1)) + 1;
  const rotate = <T,>(items: T[]) => [...items.slice(shift), ...items.slice(0, shift)];
  const answerIndex = (question.answerIndex - shift + question.options.length) % question.options.length;
  return {
    ...question,
    prompt: `换个角度再判断：${question.prompt}`,
    id: question.id,
    questionSlotId: question.questionSlotId ?? question.id,
    options: rotate(question.options),
    answerIndex,
    misconceptionIds: rotate(question.misconceptionIds),
    misconceptionLabels: rotate(question.misconceptionLabels),
  };
}

function getStageRound(history: LearningEvent[], stage: PracticeStage) {
  return history.filter((event) => event.practiceStage === stage).reduce((round, event) => Math.max(round, event.practiceRound ?? 0), 0);
}

function getRoundEvents(history: LearningEvent[], stage: PracticeStage, round: number) {
  return history.filter((event) => event.practiceStage === stage && (event.practiceRound ?? 0) === round);
}

function getStageResult(history: LearningEvent[], stage: PracticeStage) {
  const round = getStageRound(history, stage);
  const roundEvents = getRoundEvents(history, stage, round);
  const slots = new Map<string, LearningEvent>();
  for (const event of roundEvents) {
    const slotId = event.questionSlotId ?? event.questionId;
    if (slotId) slots.set(slotId, event);
  }
  const latestAnswers = [...slots.values()];
  const attempted = latestAnswers.length;
  const correct = latestAnswers.filter((event) => event.outcome === "correct" && !event.usedHint).length;
  return { stage, round, attempted, correct, complete: attempted >= 3 && correct >= 3, slots };
}

function getPracticeHistory(knowledgeId: string, events: LearningEvent[]) {
  return events.filter((event) => event.type === "answer.submitted" && event.knowledgeId === knowledgeId && event.practiceStage);
}

export function getLatestPracticeRunId(knowledgeId: string, events: LearningEvent[]): string | undefined {
  const latest = getPracticeHistory(knowledgeId, events).at(-1);
  return latest?.practiceRunId;
}

function selectPracticeRun(knowledgeId: string, events: LearningEvent[], requestedRunId?: string) {
  const all = getPracticeHistory(knowledgeId, events);
  const activeRunId = requestedRunId ?? all.at(-1)?.practiceRunId;
  return all.filter((event) => event.practiceRunId === activeRunId);
}

export function getPracticeForKnowledge(knowledgeId: string, events: LearningEvent[], parameters: Record<string, number>, practiceRunId?: string): MechanicsPracticeQuestion | undefined {
  if (!baseQuestions[knowledgeId]) return undefined;
  const history = selectPracticeRun(knowledgeId, events, practiceRunId);
  const results = stageOrder.map((stage) => getStageResult(history, stage));
  if (results.every((result) => result.complete)) {
    const lastPracticeAt = history[history.length - 1]?.occurredAt ?? Date.now();
    if (Date.now() - lastPracticeAt < REVIEW_INTERVAL_MS) return undefined;
    const result = results[1];
    const round = result.round + 1;
    const review = makeApplicationQuestion(knowledgeId, parameters, 0);
    return review ? { ...review, id: `${review.id}-r${round}-a1`, questionSlotId: review.id, questionSlotNumber: 1, slotAttempt: 1, practiceRound: round } : undefined;
  }

  for (const result of results) {
    if (result.complete) continue;
    const round = result.round;
    const roundEvents = getRoundEvents(history, result.stage, round);
    const candidates = [0, 1, 2].map((variant) => getStageQuestionSet(knowledgeId, result.stage, parameters, variant));
    const slotIds = candidates.map((candidate) => candidate?.id).filter((id): id is string => !!id);
    const slotFor = (event: LearningEvent) => event.questionSlotId
      ?? slotIds.find((slotId) => event.questionId === `${slotId}-r${round}` || event.questionId?.startsWith(`${slotId}-r${round}-a`))
      ?? event.questionId;
    const latestBySlot = new Map<string, LearningEvent>();
    for (const event of roundEvents) {
      const slotId = slotFor(event);
      if (slotId) latestBySlot.set(slotId, event);
    }

    const nextUnansweredIndex = candidates.findIndex((candidate) => candidate && !latestBySlot.has(candidate.id));
    const nextIndex = nextUnansweredIndex >= 0
      ? nextUnansweredIndex
      : candidates.findIndex((candidate) => {
        if (!candidate) return false;
        const latest = latestBySlot.get(candidate.id);
        return latest?.outcome !== "correct" || !!latest.usedHint;
      });
    if (nextIndex < 0) return undefined;

    const candidate = candidates[nextIndex];
    if (!candidate) return undefined;
    const previousAttempts = roundEvents.filter((event) => slotFor(event) === candidate.id).length;
    let question = candidate;
    if (previousAttempts > 0) {
      if (result.stage === "application") {
        question = makeApplicationQuestion(knowledgeId, parameters, (nextIndex + previousAttempts) % 3) ?? candidate;
      } else {
        question = retryVariant(candidate, previousAttempts);
      }
    }
    return {
      ...question,
      id: `${candidate.id}-r${round}-a${previousAttempts + 1}`,
      questionSlotId: candidate.id,
      questionSlotNumber: nextIndex + 1,
      slotAttempt: previousAttempts + 1,
      practiceRound: round,
    };
  }
  return undefined;
}

export function getPracticeForKnowledgeStage(knowledgeId: string, stage: PracticeStage, events: LearningEvent[], parameters: Record<string, number>, practiceRunId?: string): MechanicsPracticeQuestion | undefined {
  if (!baseQuestions[knowledgeId]) return undefined;
  const history = selectPracticeRun(knowledgeId, events, practiceRunId);
  const result = getStageResult(history, stage);
  if (result.complete) return undefined;

  const round = result.round;
  const roundEvents = getRoundEvents(history, stage, round);
  const candidates = [0, 1, 2].map((variant) => getStageQuestionSet(knowledgeId, stage, parameters, variant));
  const slotIds = candidates.map((candidate) => candidate?.id).filter((id): id is string => !!id);
  const slotFor = (event: LearningEvent) => event.questionSlotId
    ?? slotIds.find((slotId) => event.questionId === `${slotId}-r${round}` || event.questionId?.startsWith(`${slotId}-r${round}-a`))
    ?? event.questionId;
  const latestBySlot = new Map<string, LearningEvent>();
  for (const event of roundEvents) {
    const slotId = slotFor(event);
    if (slotId) latestBySlot.set(slotId, event);
  }

  const nextUnansweredIndex = candidates.findIndex((candidate) => candidate && !latestBySlot.has(candidate.id));
  const nextIndex = nextUnansweredIndex >= 0
    ? nextUnansweredIndex
    : candidates.findIndex((candidate) => {
      if (!candidate) return false;
      const latest = latestBySlot.get(candidate.id);
      return latest?.outcome !== "correct" || !!latest.usedHint;
    });
  if (nextIndex < 0) return undefined;

  const candidate = candidates[nextIndex];
  if (!candidate) return undefined;
  const previousAttempts = roundEvents.filter((event) => slotFor(event) === candidate.id).length;
  let question = candidate;
  if (previousAttempts > 0) {
    question = stage === "application"
      ? makeApplicationQuestion(knowledgeId, parameters, (nextIndex + previousAttempts) % 3) ?? candidate
      : retryVariant(candidate, previousAttempts);
  }
  return {
    ...question,
    id: `${candidate.id}-r${round}-a${previousAttempts + 1}`,
    questionSlotId: candidate.id,
    questionSlotNumber: nextIndex + 1,
    slotAttempt: previousAttempts + 1,
    practiceRound: round,
  };
}

export function getPracticeProgress(knowledgeId: string, events: LearningEvent[], practiceRunId?: string) {
  const history = selectPracticeRun(knowledgeId, events, practiceRunId);
  const stageResults = stageOrder.map((stage) => getStageResult(history, stage));
  const allStagesComplete = stageResults.every((item) => item.complete);
  const lastPracticeAt = history[history.length - 1]?.occurredAt ?? 0;
  const reviewDue = allStagesComplete && Date.now() - lastPracticeAt >= REVIEW_INTERVAL_MS;
  return {
    completed: stageResults.filter((item) => item.complete).length,
    total: stageOrder.length,
    mastered: allStagesComplete && !reviewDue,
    reviewDue,
    stageResults,
  };
}
