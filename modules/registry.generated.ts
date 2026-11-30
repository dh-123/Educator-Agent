import module0 from "./chemistry";
import module1 from "./electricity";
import module2 from "./mechanics";
import type { Subject, SubjectModule } from "./contracts";

export const subjectModules = {
  "chemistry": module0,
  "electricity": module1,
  "mechanics": module2,
} satisfies Record<Subject, SubjectModule>;
export const subjects = Object.fromEntries(Object.entries(subjectModules).map(([id, module]) => [id, module.config])) as unknown as Record<Subject, SubjectModule["config"]>;
export const lessons = Object.values(subjectModules).map((module) => module.lesson);
