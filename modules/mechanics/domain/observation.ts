import type { MechanicsEvidence } from "./types";

export type Observation = { evidence: MechanicsEvidence; parameters: Record<string, number>; state: Record<string, number>; time: number };
export function explainObservation({ evidence, parameters: p, state: s, time }: Observation) {
  const a = evidence.answer, kind = evidence.scene.type;
  if (kind === "incline") {
    const parallel = a.Gw * Math.sin(p.theta * Math.PI / 180);
    return !a.sliding ? {
      phenomenon: "从静止释放后，滑块仍停在原位，速度为 0。",
      cause: `沿斜面重力分量为 ${parallel.toFixed(2)} N，不超过最大静摩擦力 ${(p.muStatic * a.N).toFixed(2)} N；实际静摩擦力为 ${a.f.toFixed(2)} N，恰好将其平衡。`,
      conclusion: "沿斜面合力为 0，加速度为 0。静止是受力平衡的结果，并非动画未启动。",
    } : {
      phenomenon: `截至 ${time.toFixed(3)} s，滑块沿斜面向下运动，当前速度为 ${s.v.toFixed(2)} m/s。${s.done ? "已到达演示测量边界，末速度读数保留。" : "本次仅观察到当前时刻，尚未到达测量终点。"}`,
      cause: `沿面重力 ${parallel.toFixed(2)} N 克服摩擦力 ${a.f.toFixed(2)} N，产生向下的合力 ${(p.mass * a.a).toFixed(2)} N。`,
      conclusion: `由 a = F合/m，理论加速度为 ${a.a.toFixed(3)} m/s²，滑块加速下滑。${s.done ? "演示结束不代表滑块受到撞击而停止。" : "继续播放可观察速度进一步增大。"}`,
    };
  }
  if (kind === "pulley") return !a.moving ? {
    phenomenon: "释放后滑块 A 与悬挂物 B 均保持静止。",
    cause: `悬挂物重力 ${a.GB.toFixed(2)} N 不超过桌面的最大静摩擦力 ${((p.mu + 0.05) * a.N).toFixed(2)} N。张力与静摩擦力均为 ${a.T.toFixed(2)} N。`,
    conclusion: "A、B 各自受力平衡，系统加速度为 0。本模型的静摩擦系数取 μ + 0.05。",
  } : {
    phenomenon: `截至 ${time.toFixed(3)} s，A 向右、B 向下运动，速率为 ${s.v.toFixed(2)} m/s。${s.done ? "已到达测量终点。" : "当前为中途观察。"}`,
    cause: `整体驱动力为 mB·g − f = ${(a.GB - a.f).toFixed(2)} N；B 所受向下合力为 mB·g − T，张力 ${a.T.toFixed(2)} N 小于其重力 ${a.GB.toFixed(2)} N。`,
    conclusion: `两物体由绳连接，速率相同；系统理论加速度为 ${a.a.toFixed(3)} m/s²，沿各自运动方向加速。`,
  };
  if (kind === "collision") return !s.collided ? {
    phenomenon: `截至 ${time.toFixed(3)} s，两车尚未碰撞；小车 1 速度为 ${s.v1.toFixed(2)} m/s，小车 2 仍静止。`,
    cause: "水平面无摩擦，碰撞前两车没有水平相互作用力，因此各自保持原来的速度。",
    conclusion: "当前不能把理论碰后速度当作已观察结果。继续播放至碰撞发生后，再比较两车速度和动能。",
  } : {
    phenomenon: `碰撞已发生；截至 ${time.toFixed(3)} s，两车当前速度为 ${s.v1.toFixed(2)}、${s.v2.toFixed(2)} m/s。${p.e === 0 ? "两车碰后粘连，同速运动。" : s.v1 < -0.01 ? "小车 1 已反向运动。" : "两车碰后分离。"}`,
    cause: "碰撞中两车的相互作用力大小相等、方向相反；系统水平方向无外力，总动量守恒。",
    conclusion: `当前为${p.e === 1 ? "弹性碰撞，理论总动能守恒" : "完全非弹性碰撞，部分动能转化为内能"}。理论碰后速度为 ${a.v1.toFixed(2)}、${a.v2.toFixed(2)} m/s，理论动能损失为 ${a.keLoss.toFixed(2)} J；仿真读数可能存在数值误差。`,
  };
  const force = -p.k * s.x;
  return {
    phenomenon: `截至 ${time.toFixed(3)} s，振子位移为 ${s.x.toFixed(3)} m，速度为 ${s.v.toFixed(2)} m/s；动能 ${s.Ek.toFixed(3)} J，弹性势能 ${s.Ep.toFixed(3)} J。${s.done ? "已完成三个周期的演示。" : "这是当前时刻的运动状态。"}`,
    cause: `回复力 F = −kx = ${force.toFixed(2)} N，始终指向平衡位置；靠近平衡位置时势能转化为动能，远离时动能转化为势能。`,
    conclusion: `理想模型中机械能恒为 ${a.E.toFixed(3)} J，周期为 ${a.period.toFixed(3)} s。平衡位置处速度最大、回复力为零；端点处速度为零、回复力最大。`,
  };
}
