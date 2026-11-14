import type { SceneProps } from "./scenes";

export function SceneReadout({ evidence, state }: Pick<SceneProps, "evidence" | "state">) {
  const kind = evidence.scene.type, answer = evidence.answer;
  const metric = (label: string, value: string, color?: string) => <span key={label} className="mmlab-scene-metric"><b style={{ color }}>{label}</b> {value}</span>;
  return <div className="mmlab-scene-metrics" aria-live="off">
    {kind === "incline" && <>
      {metric("θ", `${evidence.scene.params.thetaDeg}° · 与水平面夹角`)}
      {metric("G", `${answer.Gw.toFixed(1)} N`, "#c94766")}{metric("N", `${answer.N.toFixed(1)} N`, "#6052bd")}{metric("f", `${answer.f.toFixed(2)} N`, "#16826b")}
      {metric("v", `${state.v.toFixed(2)} m/s`)}
    </>}
    {kind === "pulley" && <>
      {metric("A 重力", `${answer.GA.toFixed(1)} N`, "#c94766")}{metric("A 支持力", `${answer.N.toFixed(1)} N`, "#6052bd")}
      {metric("绳张力", `${answer.T.toFixed(1)} N`, "#3269af")}{metric("摩擦力", `${answer.f.toFixed(2)} N`, "#16826b")}{metric("B 重力", `${answer.GB.toFixed(1)} N`, "#c94766")}
    </>}
    {kind === "collision" && <>
      <span className="mmlab-scene-metric" data-collision-phase={state.collided ? "after" : "before"}><b>{!state.collided ? "碰撞前" : state.time - state.collisionTime < 0.15 ? "接触发生" : "碰撞后"}</b>{state.collided ? ` · ${state.collisionTime.toFixed(3)} s 接触` : ""}</span>
      {metric("v₁", `${state.v1.toFixed(2)} m/s`, "#6052bd")}{metric("v₂", `${state.v2.toFixed(2)} m/s`, "#6052bd")}
    </>}
    {kind === "spring" && <>
      {metric("位移 x", `${state.x.toFixed(3)} m`)}{metric("速度 v", `${state.v.toFixed(2)} m/s`, "#6052bd")}{metric("回复力 F", `${(-answer.k * state.x).toFixed(2)} N`, "#16826b")}
    </>}
  </div>;
}

export function SceneEnergy({ evidence, state }: Pick<SceneProps, "evidence" | "state">) {
  const total = evidence.answer.E;
  return <div className="mmlab-scene-energy" aria-label="弹簧能量" aria-live="off">
    {[{ label: "动能", value: state.Ek, color: "#16826b" }, { label: "势能", value: state.Ep, color: "#6052bd" }].map(item => <div key={item.label}><span>{item.label}</span><span className="mmlab-energy-track"><i style={{ width: `${Math.max(0, Math.min(1, item.value / total)) * 100}%`, background: item.color }}/></span><b>{item.value.toFixed(3)} J</b></div>)}
    <p>总机械能 {total.toFixed(3)} J · 理想无阻尼模型</p>
  </div>;
}
