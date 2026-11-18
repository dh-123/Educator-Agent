import type { SubjectModule } from "../contracts";
import Scene from "./components/ExperimentScene";
import { config, lesson } from "./config";

export const chemistryModule = { id: "chemistry", config, lesson, Scene } satisfies SubjectModule;
export default chemistryModule;
