import Link from "next/link";
import { MechanicsLab } from "@/modules/mechanics/lab";
export default function MechanicsPage() {
  return <main style={{ maxWidth: 1440, margin: "auto", padding: 20 }}><p><Link href="/science-modules">← 返回科学实验模块</Link></p><MechanicsLab/></main>;
}
