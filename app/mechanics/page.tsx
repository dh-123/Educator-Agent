import type { Metadata } from "next";
import Link from "next/link";
import { MechanicsLab } from "@/modules/mechanics/lab";

export const metadata: Metadata = {
  title: "力学 · 实验台",
  description: "斜面与滑轮连接体：由求解器精确计算、可视化交互的力学实验台。",
};

export default function MechanicsPage() {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex items-center justify-between">
        <Link href="/prototype" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
          ← 返回工作台
        </Link>
        <span className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Mechanics</span>
      </div>
      <MechanicsLab />
    </main>
  );
}
