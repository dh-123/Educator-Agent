import { explanationSchema, solveDerivation, type DerivationRequest, type DerivationResult } from "../domain/derivation";

type Evidence = ReturnType<typeof solveDerivation>;
export type GenerateExplanation = (request: DerivationRequest, evidence: Evidence) => Promise<unknown>;

// Per-process bounded cache and in-flight coalescing; failed responses are never cached.
export function createDerivationService(generate: GenerateExplanation, now = Date.now) {
  const cache = new Map<string, { expires: number; result: DerivationResult }>();
  const pending = new Map<string, Promise<DerivationResult>>();
  return async (request: DerivationRequest, configuration: string) => {
    const key = JSON.stringify([configuration, request]);
    const hit = cache.get(key);
    if (hit && hit.expires > now()) return { result: hit.result, cached: true };
    cache.delete(key);
    const existing = pending.get(key);
    if (existing) return { result: await existing, cached: true };
    if (pending.size >= 4) throw new Error("BUSY");
    const task = (async () => {
      const evidence = solveDerivation(request);
      const explanation = explanationSchema.parse(await generate(request, evidence));
      if (explanation.steps.length !== evidence.causalChain.length || explanation.steps.some((s, i) => s.step !== evidence.causalChain[i].step)) {
        throw new Error("INVALID_OUTPUT");
      }
      const result: DerivationResult = {
        overview: explanation.overview, pitfall: explanation.pitfall,
        steps: evidence.causalChain.map((s, i) => ({ step: s.step, law: s.law, formula: s.formula, explanation: explanation.steps[i].explanation })),
      };
      if (request.focus === "prediction" && explanation.coachingQuestion) {
        result.coachingQuestion = explanation.coachingQuestion;
      }
      if (cache.size >= 100) cache.delete(cache.keys().next().value!);
      cache.set(key, { result, expires: now() + 30 * 60_000 });
      return result;
    })();
    pending.set(key, task);
    try { return { result: await task, cached: false }; }
    finally { pending.delete(key); }
  };
}
