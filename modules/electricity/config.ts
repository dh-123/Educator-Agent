import type { Lesson, SubjectConfig } from "../contracts";

export const config = {
    name: "电学", product: "CircuTutor", eyebrow: "电流与电路 · 实验 02", title: "并联电路的电流规律",
    description: "调节电路参数，比较电流与功率变化，完成答题、诊断和后续练习。",
    question: "断开开关 S₂，灯泡 L₁ 的亮度会如何变化？",
    options: ["变亮", "变暗", "保持不变", "熄灭"], correct: 2,
    hint: "沿着导线看一看：电流到达分流点后，有几条可以独立通过的路径？",
    explanation: "在这个理想电源示例中，两条支路独立接在电源两端。断开 S₂ 不改变 L₁ 两端的电压，所以 L₁ 亮度不变。",
    goal: "理解并联电路中各支路的独立性", tags: ["并联电路", "电流规律", "因果推理"],
    parameter: "电源电压", unit: "V", min: 3, max: 12, initial: 6,
    action: "支路开关 S₂", active: "闭合", inactive: "断开", preview: false,
    sceneTitle: "电路探索", legend: "电流方向", sceneHelp: "点击 S₂，探索支路的变化", precision: 1, step: 0.5, switchHelp: "探索两条支路之间的关系", observationPrompt: "一个支路被断开，另一个支路的电流路径还完整吗？",
} satisfies SubjectConfig;

export const lesson: Lesson = { subject: "electricity", title: "并联电路的电流规律", subtitle: "支路改变时，其他支路会怎样？", level: "基础探索", time: "15 分钟", number: "02" };
