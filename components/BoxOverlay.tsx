"use client";

import { useTranslations } from "next-intl";
import { cn } from "cn";
import type { Question } from "@/lib/ocr/types";

/**
 * 每道题一种颜色（按题目顺序循环使用）。
 * Tailwind 只识别源码中完整写出的类名，所以每种颜色的类名都完整写在这里，不能拼接。
 */
const COLORS = [
  { box: "border-sky-500 bg-sky-500/15", tag: "bg-sky-600" },
  { box: "border-amber-500 bg-amber-500/15", tag: "bg-amber-600" },
  { box: "border-emerald-500 bg-emerald-500/15", tag: "bg-emerald-600" },
  { box: "border-rose-500 bg-rose-500/15", tag: "bg-rose-600" },
  { box: "border-violet-500 bg-violet-500/15", tag: "bg-violet-600" },
  { box: "border-orange-500 bg-orange-500/15", tag: "bg-orange-600" },
] as const;

interface BoxOverlayProps {
  /** 当前（可能已编辑过的）题目：框按修改后的状态显示 */
  questions: Question[];
}

/**
 * 原图上的识别框叠加层：用半透明彩色矩形标出所有图形框，左上角标注所属题号。
 * 放在一个与图片大小完全相同的 relative 容器里，用百分比定位，图片缩放时框跟着缩放。
 * 框的坐标是 bbox 本身（模型给的框不含裁剪时加的边距）；bbox 为 null 的图形没有位置，不显示。
 * 只用于查看，对读屏软件隐藏（图形本身在右侧结果里都有文字说明和操作按钮）。
 */
export default function BoxOverlay({ questions }: BoxOverlayProps) {
  const t = useTranslations("Figures");

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      {questions.flatMap((q, qi) => {
        const color = COLORS[qi % COLORS.length];
        const name = q.number ?? String(qi + 1);
        return q.figures.map((f, fi) => {
          if (!f.bbox) return null;
          const [x1, y1, x2, y2] = f.bbox;
          return (
            <div
              key={`${qi}-${fi}-${f.id}`}
              className={cn("absolute rounded-sm border-2", color.box)}
              style={{
                left: `${x1 / 10}%`,
                top: `${y1 / 10}%`,
                width: `${(x2 - x1) / 10}%`,
                height: `${(y2 - y1) / 10}%`,
              }}
            >
              <span
                className={cn(
                  "absolute top-0 left-0 max-w-full truncate rounded-br-sm px-1 text-[10px] leading-4 font-medium text-white sm:text-xs sm:leading-5",
                  color.tag,
                )}
              >
                {t("boxLabel", { name, id: f.id })}
              </span>
            </div>
          );
        });
      })}
    </div>
  );
}
