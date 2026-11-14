import type { SceneProps } from "./scenes";

export default function MotionNotice({ evidence, state, playing, elapsed = 0, observed = false }: Pick<SceneProps, "evidence" | "state"> & {
  playing: boolean; elapsed?: number; observed?: boolean;
}) {
  const kind = evidence.scene.type;
  const time = state.time ?? elapsed;
  const stationary = kind === "incline" ? !evidence.answer.sliding : kind === "pulley" ? !evidence.answer.moving : false;
  let phase = "running", text = "";
  if (!playing && time === 0 && !observed) {
    phase = "idle"; text = "待播放 · 按当前条件释放，观察物体运动";
  } else if (stationary) {
    phase = "stationary"; text = kind === "incline" ? "已释放 · 滑块保持静止，静摩擦足以平衡沿面重力" : "已释放 · 连接体保持静止，摩擦足以平衡悬挂物的牵引";
  } else if (state.done) {
    phase = "ended"; text = kind === "spring" ? "演示结束 · 已完成三个振动周期" : "演示结束 · 已到达测量边界，保留末速度读数";
  } else if (!playing) {
    phase = "paused"; text = "已暂停 · 画面与物理时间已冻结，继续播放可观察后续运动";
  } else if (kind === "incline") {
    text = "滑块沿斜面加速下滑";
  } else if (kind === "pulley") {
    text = "滑块 A 向右加速，悬挂物 B 向下加速";
  } else if (kind === "collision") {
    text = !state.collided ? "小车 ₁ 向右运动，接近小车 ₂" : time - state.collisionTime < 0.15 ? "两车正在发生碰撞" : evidence.answer.e === 0 ? "两车碰后粘连，以相同速度运动" : state.v1 < -0.01 ? "碰撞后两车分离，小车 ₁ 反向运动" : Math.abs(state.v1) < 0.01 ? "碰撞后小车 ₁ 停止，小车 ₂ 向右运动" : "碰撞后两车分离，分别匀速运动";
  } else {
    const amplitude = evidence.answer.amplitude;
    text = Math.abs(state.x) < amplitude * 0.08 ? "振子经过平衡位置，速度接近最大" : state.x * state.v < 0 ? "振子向平衡位置运动，速度增大" : state.x * state.v > 0 ? "振子远离平衡位置，速度减小" : "振子从最大位移处释放，开始向平衡位置运动";
  }
  return <div className={`mmlab-motion-notice is-${phase}`} data-motion-state={phase} aria-label="动画状态" aria-live="off"><i aria-hidden="true"/><span>{text}</span></div>;
}
