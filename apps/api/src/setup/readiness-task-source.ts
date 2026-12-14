import type {
  ReadinessTaskFact,
  ReadinessTaskKey,
} from "@pharmaceylon/shared";

/**
 * OB1 A3: a task another module adds to Get started without touching it. Register a class
 * that implements `ReadinessTaskSource` under `READINESS_TASK_SOURCES` (a Nest multi-provider)
 * and add the task's key and stage to `READINESS_TASKS` in @pharmaceylon/shared. Readiness
 * asks every source for its tasks on each read, so there is no task store to keep in step.
 */
export const READINESS_TASK_SOURCES = Symbol("READINESS_TASK_SOURCES");

export type ReadinessTaskContext = Readonly<{
  tenantId: string;
  branchId: string;
}>;

export type SourcedReadinessTask = {
  key: ReadinessTaskKey;
  title: string;
  description: string;
  complete: boolean;
  available: boolean;
  href: string;
  facts?: ReadinessTaskFact[];
  /** Optional tasks never gate selling. A source's task gates selling only if it says so. */
  optional?: boolean;
};

export interface ReadinessTaskSource {
  tasks(context: ReadinessTaskContext): Promise<SourcedReadinessTask[]>;
}
