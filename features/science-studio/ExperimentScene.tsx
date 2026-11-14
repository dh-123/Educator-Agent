"use client";

import { subjectModules } from "@/modules/registry";
import type { ExperimentSceneProps, Subject } from "@/modules/contracts";

export default function ExperimentScene({ subject, ...props }: ExperimentSceneProps & { subject: Subject }) {
  const Scene = subjectModules[subject].Scene;
  return <Scene {...props} />;
}
