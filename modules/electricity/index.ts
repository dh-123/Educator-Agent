import type { SubjectModule } from "../contracts";
import Scene from "./components/ExperimentScene";
import { config, lesson } from "./config";

export const electricityModule = { id: "electricity", config, lesson, Scene } satisfies SubjectModule;
export default electricityModule;
