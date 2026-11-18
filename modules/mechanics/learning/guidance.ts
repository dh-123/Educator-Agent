import type { LearningGuidance } from "@/modules/learning/contracts";

const fallback: LearningGuidance = {
  summary: "\u{6700}\u{8fd1}\u{51e0}\u{6b21}\u{9884}\u{6d4b}\u{5728}\u{540c}\u{4e00}\u{529b}\u{5b66}\u{77e5}\u{8bc6}\u{70b9}\u{4e0a}\u{4ecd}\u{4e0d}\u{7a33}\u{5b9a}\u{3002}",
  intervention: "\u{5148}\u{9010}\u{4e2a}\u{6807}\u{51fa}\u{7269}\u{4f53}\u{6240}\u{53d7}\u{7684}\u{529b}\u{ff0c}\u{518d}\u{7528}\u{540c}\u{4e00}\u{7ec4}\u{6761}\u{4ef6}\u{91cd}\u{505a}\u{9884}\u{6d4b}\u{5e76}\u{89c2}\u{5bdf}\u{52a0}\u{901f}\u{5ea6}\u{65b9}\u{5411}\u{3002}",
};

export function mechanicsGuidance(knowledgeId: string): LearningGuidance {
  if (knowledgeId.startsWith("incline.")) return { summary: "\u{659c}\u{9762}\u{5b9e}\u{9a8c}\u{7684}\u{9884}\u{6d4b}\u{9700}\u{8981}\u{518d}\u{6838}\u{5bf9}\u{53d7}\u{529b}\u{5206}\u{89e3}\u{3002}", intervention: "\u{5206}\u{522b}\u{6807}\u{51fa}\u{91cd}\u{529b}\u{3001}\u{652f}\u{6301}\u{529b}\u{548c}\u{6469}\u{64e6}\u{529b}\u{ff0c}\u{518d}\u{6bd4}\u{8f83}\u{6cbf}\u{659c}\u{9762}\u{65b9}\u{5411}\u{7684}\u{5408}\u{529b}\u{4e0e}\u{52a0}\u{901f}\u{5ea6}\u{3002}" };
  if (knowledgeId.startsWith("pulley.")) return { summary: "\u{6ed1}\u{8f6e}\u{7cfb}\u{7edf}\u{7684}\u{9884}\u{6d4b}\u{9700}\u{8981}\u{518d}\u{6838}\u{5bf9}\u{6574}\u{4f53}\u{53d7}\u{529b}\u{3002}", intervention: "\u{628a}\u{4e24}\u{4e2a}\u{7269}\u{4f53}\u{4f5c}\u{4e3a}\u{6574}\u{4f53}\u{5217}\u{51fa}\u{5916}\u{529b}\u{ff0c}\u{518d}\u{5355}\u{72ec}\u{68c0}\u{67e5}\u{4e24}\u{4fa7}\u{52a0}\u{901f}\u{5ea6}\u{548c}\u{7ef3}\u{5f20}\u{529b}\u{5173}\u{7cfb}\u{3002}" };
  if (knowledgeId.startsWith("collision.")) return { summary: "\u{78b0}\u{649e}\u{95ee}\u{9898}\u{7684}\u{9884}\u{6d4b}\u{9700}\u{8981}\u{518d}\u{6838}\u{5bf9}\u{5b88}\u{6052}\u{91cf}\u{3002}", intervention: "\u{5148}\u{6bd4}\u{8f83}\u{78b0}\u{649e}\u{524d}\u{540e}\u{603b}\u{52a8}\u{91cf}\u{ff0c}\u{518d}\u{6839}\u{636e}\u{6062}\u{590d}\u{7cfb}\u{6570}\u{5224}\u{65ad}\u{52a8}\u{80fd}\u{662f}\u{5426}\u{5b88}\u{6052}\u{3002}" };
  if (knowledgeId.startsWith("spring.")) return { summary: "\u{5f39}\u{7c27}\u{632f}\u{5b50}\u{7684}\u{9884}\u{6d4b}\u{9700}\u{8981}\u{518d}\u{6838}\u{5bf9}\u{80fd}\u{91cf}\u{8f6c}\u{6362}\u{3002}", intervention: "\u{5728}\u{5e73}\u{8861}\u{4f4d}\u{7f6e}\u{548c}\u{6700}\u{5927}\u{4f4d}\u{79fb}\u{5904}\u{6bd4}\u{8f83}\u{52a8}\u{80fd}\u{3001}\u{5f39}\u{6027}\u{52bf}\u{80fd}\u{4e0e}\u{603b}\u{673a}\u{68b0}\u{80fd}\u{3002}" };
  return fallback;
}
