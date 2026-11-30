"use client";

import { forwardRef, memo, useImperativeHandle, useState, type ComponentType } from "react";
import type { SceneProps } from "./scenes";
import type { Snapshot, TrailPoint } from "../simulation/engine";
import { SceneEnergy, SceneReadout } from "./SceneReadout";
import MotionNotice from "./MotionNotice";

export type SceneHandle = { publish: (snapshot: Snapshot | null, trail?: readonly TrailPoint[]) => void };
const AnimatedScene = memo(forwardRef<SceneHandle, SceneProps & { Scene: ComponentType<SceneProps>; playing: boolean; elapsed: number; observed: boolean; compact?: boolean }>(
  function AnimatedScene({ Scene, playing, elapsed, observed, compact = false, ...props }, ref) {
    const [motion, setMotion] = useState<{ snapshot: Snapshot; trail: readonly TrailPoint[] } | null>(null);
    useImperativeHandle(ref, () => ({ publish: (snapshot, trail = []) => setMotion(snapshot ? { snapshot, trail } : null) }), []);
    const state = motion?.snapshot ?? props.state;
    const kind = props.evidence.scene.type;
    const caption = kind === "incline" ? "轨迹点每隔 0.2 秒记录滑块中心；间距越大，速度越快。N 垂直斜面，f 沿面向上，G 竖直向下。" : kind === "pulley" ? "A、B 分别受力；轻绳两端张力大小相同。灰色虚线为测量终点。" : kind === "collision" ? "v 表示速度，不是力；箭头比例保持不变。灰色虚线为测量边界。" : Math.abs(state.x) <= props.evidence.answer.amplitude * 0.1 ? "经过平衡位置：回复力接近零，动能接近最大。" : "回复力 F 始终指向平衡位置；v 表示当前运动方向。";
    return <div className="mmlab-scene-layout" data-scene={kind} data-compact={compact || undefined}>
      {!compact && <MotionNotice evidence={props.evidence} state={state} playing={playing} elapsed={elapsed} observed={observed}/>}
      {!compact && <SceneReadout evidence={props.evidence} state={state}/>}
      <div className="mmlab-scene-viewport"><Scene {...props} state={state} trail={motion?.trail ?? props.trail}/></div>
      {!compact && kind === "spring" && <SceneEnergy evidence={props.evidence} state={state}/>}
      {!compact && <p className="mmlab-scene-caption">{caption}</p>}
    </div>;
  },
));
export default AnimatedScene;
