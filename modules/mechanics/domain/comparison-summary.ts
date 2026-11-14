import type { ComparisonFrame, ComparisonTrial } from "../simulation/comparison";

export function comparisonSummary(trials: ComparisonTrial[], frame: ComparisonFrame): string {
  if (!frame.done) return "";
  const kind = trials[0].evidence.scene.type;
  const [a, b] = frame.trials;
  if (a.stationary && b.stationary) return "两组均保持静止：当前驱动力均未超过静摩擦能够平衡的范围，均不会到达终点。";
  if (a.stationary || b.stationary) return `${a.stationary ? "A" : "B"} 组保持静止，静摩擦能够平衡驱动力；${a.stationary ? "B" : "A"} 组发生运动。静止组没有到达时间。`;
  if (kind === "incline" || kind === "pulley") {
    const difference = Math.abs(a.arrivedAt! - b.arrivedAt!);
    const aa = trials[0].evidence.answer.a, ab = trials[1].evidence.answer.a;
    if (Math.abs(aa - ab) < 1e-8) return "两组加速度相同，在相同距离上同时到达。即使合力不同，只要合力与质量的比值相同，加速度仍相同。";
    const faster = a.arrivedAt! < b.arrivedAt! ? "A" : "B";
    return `${faster} 组比另一组早到达 ${difference.toFixed(3)} 秒；两组均从静止走过相同距离，${faster} 组加速度更大，因此用时更短。`;
  }
  if (kind === "spring") return `A 组周期 ${trials[0].evidence.answer.period.toFixed(3)} s，B 组周期 ${trials[1].evidence.answer.period.toFixed(3)} s。两组各演示三个周期，演示结束时间的差异来自周期；周期由质量和劲度系数决定，与理想模型中的振幅无关。`;
  return `A 组碰后理论速度为 ${trials[0].evidence.answer.v1.toFixed(2)}、${trials[0].evidence.answer.v2.toFixed(2)} m/s，动能损失 ${trials[0].evidence.answer.keLoss.toFixed(2)} J；B 组为 ${trials[1].evidence.answer.v1.toFixed(2)}、${trials[1].evidence.answer.v2.toFixed(2)} m/s，动能损失 ${trials[1].evidence.answer.keLoss.toFixed(2)} J。两组总动量均守恒；到达画面边界的时间不代表碰撞持续时间。`;
}
