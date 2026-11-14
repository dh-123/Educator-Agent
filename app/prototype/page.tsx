import type { Metadata } from "next";
import { ScienceStudio } from "@/features/science-studio";
import "@/features/science-studio/studio.css";

export const metadata: Metadata = {
  title: "智慧教材 · 科学学习工作台",
  description: "连接电学、力学与化学的科学学习工作台",
  robots: { index: false, follow: false },
};

export default function PrototypePage() {
  return <ScienceStudio />;
}
