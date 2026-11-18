# Shared learning support flow

The three workspaces emit the `LearningEventInput` contract from `workspace-contracts.ts` when a learner's answer or prediction has been evaluated. The host adds module/session metadata and keeps recent events in page memory. `assess.ts` groups evidence by module and knowledge point and surfaces a support suggestion after repeated weak outcomes.

The baseline is deterministic and explainable. It does not make a permanent learner profile, transmit answer text, or claim a certain diagnosis. Module teams can later add knowledge point maps and intervention resources in their own module directories without changing the shared event envelope. The electricity Python simulator remains a module-specific calculation service.
