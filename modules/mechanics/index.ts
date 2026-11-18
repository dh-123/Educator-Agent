import type { SubjectModule } from "../contracts";
import Scene from "./components/ExperimentScene";
import { config, lesson } from "./config";

export const mechanicsModule = { id: "mechanics", config, lesson, Scene } satisfies SubjectModule;
export default mechanicsModule;
