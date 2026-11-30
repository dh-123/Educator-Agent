import { z } from "zod";
import { solveCollision, solveIncline, solvePulley, solveSpring } from "./solver";

const number = (min: number, max: number) => z.number().finite().min(min).max(max);
export const derivationRequestSchema = z.discriminatedUnion("model", [
  z.object({ focus: z.literal("prediction").optional(), prediction: z.number().int().min(0).max(3).optional(), model: z.literal("incline"), parameters: z.object({ theta: number(5, 60), mass: number(0.5, 5), mu: number(0, 0.6), muStatic: number(0, 0.8) }).strict().refine(v => v.muStatic >= v.mu, "静摩擦系数不能小于动摩擦系数") }).strict(),
  z.object({ focus: z.literal("prediction").optional(), prediction: z.number().int().min(0).max(3).optional(), model: z.literal("collision"), parameters: z.object({ m1: number(0.5, 5), m2: number(0.5, 5), v0: number(1, 5), e: z.union([z.literal(0), z.literal(1)]) }).strict() }).strict(),
  z.object({ focus: z.literal("prediction").optional(), prediction: z.number().int().min(0).max(3).optional(), model: z.literal("pulley"), parameters: z.object({ mA: number(0.5, 5), mB: number(0.5, 5), mu: number(0, 0.6) }).strict() }).strict(),
  z.object({ focus: z.literal("prediction").optional(), prediction: z.number().int().min(0).max(3).optional(), model: z.literal("spring"), parameters: z.object({ k: number(10, 200), mass: number(0.1, 2), amplitude: number(0.02, 0.2) }).strict() }).strict(),
]).refine(request => !request.focus || request.prediction !== undefined, "Prediction is required for focused explanation");
export type DerivationRequest = z.infer<typeof derivationRequestSchema>;
export const explanationSchema = z.object({
  overview: z.string().trim().min(1).max(120),
  steps: z.array(z.object({ step: z.number().int().min(1).max(4), explanation: z.string().trim().min(1).max(160) }).strict()).min(1).max(4),
  pitfall: z.string().trim().min(1).max(100),
  coachingQuestion: z.string().trim().min(1).max(120).optional(),
}).strict();
export type Explanation = z.infer<typeof explanationSchema>;
export function solveDerivation(request: DerivationRequest) {
  switch (request.model) {
    case "incline": return solveIncline({ thetaDeg: request.parameters.theta, ...request.parameters });
    case "collision": return solveCollision(request.parameters);
    case "pulley": return solvePulley(request.parameters);
    case "spring": return solveSpring(request.parameters);
  }
}
export type DerivationResult = {
  overview: string;
  steps: { step: number; law: string; formula: string; explanation: string }[];
  pitfall: string;
  coachingQuestion?: string;
};
