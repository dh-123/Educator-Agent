import type { LearningGuidance } from "@/modules/learning/contracts";

const guidance: Record<string, LearningGuidance> = {
  phenomenon: { summary: "\u{5b9e}\u{9a8c}\u{73b0}\u{8c61}\u{7684}\u{63cf}\u{8ff0}\u{8fd8}\u{9700}\u{8981}\u{66f4}\u{51c6}\u{786e}\u{3002}", intervention: "\u{5148}\u{53ea}\u{8bb0}\u{5f55}\u{989c}\u{8272}\u{3001}\u{6c89}\u{6dc0}\u{3001}\u{6c14}\u{6ce1}\u{7b49}\u{53ef}\u{76f4}\u{63a5}\u{89c2}\u{5bdf}\u{5230}\u{7684}\u{53d8}\u{5316}\u{ff0c}\u{6682}\u{65f6}\u{4e0d}\u{5199}\u{539f}\u{56e0}\u{3002}" },
  sequence: { summary: "\u{53cd}\u{5e94}\u{8fc7}\u{7a0b}\u{7684}\u{5148}\u{540e}\u{5173}\u{7cfb}\u{8fd8}\u{9700}\u{8981}\u{5de9}\u{56fa}\u{3002}", intervention: "\u{6309}\u{52a0}\u{5165}\u{8bd5}\u{5242}\u{3001}\u{51fa}\u{73b0}\u{73b0}\u{8c61}\u{3001}\u{53cd}\u{5e94}\u{53d8}\u{5316}\u{7684}\u{987a}\u{5e8f}\u{91cd}\u{5efa}\u{5b9e}\u{9a8c}\u{8fc7}\u{7a0b}\u{3002}" },
  ions: { summary: "\u{79bb}\u{5b50}\u{53cd}\u{5e94}\u{7684}\u{5224}\u{65ad}\u{8fd8}\u{9700}\u{8981}\u{518d}\u{6838}\u{5bf9}\u{3002}", intervention: "\u{5199}\u{51fa}\u{6eb6}\u{6db2}\u{4e2d}\u{7684}\u{4e3b}\u{8981}\u{79bb}\u{5b50}\u{ff0c}\u{68c0}\u{67e5}\u{54ea}\u{4e9b}\u{79bb}\u{5b50}\u{7ed3}\u{5408}\u{751f}\u{6210}\u{6c89}\u{6dc0}\u{3001}\u{6c34}\u{6216}\u{6c14}\u{4f53}\u{3002}" },
  evidence: { summary: "\u{4ece}\u{5b9e}\u{9a8c}\u{73b0}\u{8c61}\u{5230}\u{7ed3}\u{8bba}\u{7684}\u{8bc1}\u{636e}\u{94fe}\u{8fd8}\u{4e0d}\u{591f}\u{5b8c}\u{6574}\u{3002}", intervention: "\u{628a}\u{89c2}\u{5bdf}\u{5230}\u{7684}\u{8bc1}\u{636e}\u{4e0e}\u{5316}\u{5b66}\u{7ed3}\u{8bba}\u{5206}\u{5f00}\u{5199}\u{ff0c}\u{518d}\u{8bf4}\u{660e}\u{8bc1}\u{636e}\u{5982}\u{4f55}\u{652f}\u{6301}\u{7ed3}\u{8bba}\u{3002}" },
};

export function chemistryGuidance(knowledgeId: string): LearningGuidance {
  return guidance[knowledgeId] ?? { summary: "\u{6700}\u{8fd1}\u{51e0}\u{6b21}\u{5316}\u{5b66}\u{4f5c}\u{7b54}\u{5728}\u{540c}\u{4e00}\u{77e5}\u{8bc6}\u{70b9}\u{4e0a}\u{4ecd}\u{4e0d}\u{7a33}\u{5b9a}\u{3002}", intervention: "\u{628a}\u{53ef}\u{89c1}\u{73b0}\u{8c61}\u{3001}\u{5b9e}\u{9a8c}\u{6761}\u{4ef6}\u{548c}\u{63a8}\u{65ad}\u{7ed3}\u{8bba}\u{5206}\u{5f00}\u{8bb0}\u{5f55}\u{ff0c}\u{518d}\u{5b8c}\u{6210}\u{4e00}\u{9898}\u{9488}\u{5bf9}\u{6027}\u{7ec3}\u{4e60}\u{3002}" };
}
