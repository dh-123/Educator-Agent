import type { LearningAssessment, LearningEvent, ModuleId } from "../workspace-contracts";
import type { LearningGuidance } from "./contracts";
import { mechanicsGuidance } from "../mechanics/learning/guidance";
import { electricityGuidance } from "../electricity/learning/guidance";
import { chemistryGuidance } from "../chemistry/learning/guidance";

const guidance: Record<ModuleId, (knowledgeId: string) => LearningGuidance> = {
  mechanics: mechanicsGuidance,
  electricity: electricityGuidance,
  chemistry: chemistryGuidance,
};

/** A conservative, explainable baseline: require repeated evidence on one knowledge point. */
export function assessLearning(events: LearningEvent[], module: ModuleId): LearningAssessment[] {
  const scoped = events.filter((event) => event.module === module);
  const knowledgeIds = [...new Set(scoped.map((event) => event.knowledgeId))];
  return knowledgeIds.flatMap((knowledgeId) => {
    const recent = scoped.filter((event) => event.knowledgeId === knowledgeId).slice(-5);
    const weak = recent.filter((event) => event.outcome === "incorrect" || event.outcome === "partial");
    if (weak.length < 2 || recent.slice(-2).every((event) => event.outcome === "correct")) return [];
    const lastMisconception = weak[weak.length - 1]?.misconceptionId;
    const matchingMisconception = weak.filter((event) => event.misconceptionId && event.misconceptionId === lastMisconception).length;
    const confidence = Math.min(0.9, 0.55 + weak.length * 0.08 + (matchingMisconception >= 2 ? 0.1 : 0));
    const copy = guidance[module](knowledgeId);
    return [{
      module, knowledgeId, status: "needs_support" as const, evidenceCount: weak.length, confidence,
      summary: copy.summary,
      evidence: `\u{6700}\u{8fd1} ${recent.length} \u{6b21}\u{76f8}\u{5173}\u{4f5c}\u{7b54}\u{4e2d}\u{ff0c}\u{6709} ${weak.length} \u{6b21}\u{9519}\u{8bef}\u{6216}\u{90e8}\u{5206}\u{6b63}\u{786e}\u{3002}`,
      intervention: copy.intervention,
    }];
  });
}
