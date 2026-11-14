import { electricityModule } from "./electricity";
import { mechanicsModule } from "./mechanics";
import { chemistryModule } from "./chemistry";
import type { Subject, SubjectModule } from "./contracts";

export const subjectModules: Record<Subject, SubjectModule> = {
  electricity: electricityModule, mechanics: mechanicsModule, chemistry: chemistryModule,
};
export const subjects = {
  electricity: electricityModule.config, mechanics: mechanicsModule.config, chemistry: chemistryModule.config,
};
export const lessons = Object.values(subjectModules).map(module => module.lesson);
