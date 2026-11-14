import type { Metadata } from "next";
import { ScienceStudio } from "@/features/science-studio";
import "@/features/science-studio/studio.css";

export const metadata: Metadata = { title: "化学 · 实验工作台" };

export default function Page() {
  return <ScienceStudio initialSubject="chemistry" />;
}
