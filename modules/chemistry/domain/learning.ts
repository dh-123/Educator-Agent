import { knowledgeIds, type KnowledgeId } from "./catalog";
import type { Attempt } from "./contracts";

export function summarize(history: Attempt[]) {
  return knowledgeIds.map((id) => {
    // One question gives at most one independent observation of mastery.
    const seen = new Set<string>();
    const first = history.filter((a) => {
      if (a.knowledgeId !== id || a.outcome === "unscored" || seen.has(a.questionId)) return false;
      seen.add(a.questionId); return true;
    }).slice(-8);
    const incorrect = first.filter((a) => a.outcome !== "correct").length;
    const independent = first.filter((a) => a.outcome === "correct" && !a.usedHint).length;
    const state = first.length < 2 ? "待了解" : incorrect >= 2 ? "建议巩固" : independent >= 3 && incorrect === 0 ? "掌握较稳" : "继续观察";
    return { id, count: first.length, independent, incorrect, state };
  });
}

export function nextFocus(history: Attempt[]): KnowledgeId[] {
  const summary = summarize(history);
  return [...summary].sort((a, b) => {
    const priority = (x: typeof a) => x.state === "建议巩固" ? 0 : x.count === 0 ? 1 : x.state === "掌握较稳" ? 3 : 2;
    return priority(a) - priority(b) || a.count - b.count;
  }).slice(0, 3).map((x) => x.id);
}
