import type { HabitState } from "../../shared/habits";
import type { SnapshotAuthority, SnapshotRevisionAccess } from "../revisionAuthority";
import type { TaskExecutionAuthority } from "../tasks/taskExecutionBoundary";

export interface LocalHabitCommand {
  habitId: number;
  date: string;
  completed: boolean;
}

export type HabitPersistencePhase =
  | "uninitialized"
  | "opening"
  | "migration"
  | "hydrated"
  | "error";

export type HabitRepositoryEvent =
  | { type: "habits"; state: HabitState }
  | { type: "error"; error: Error };

export interface AsyncHabitRepository {
  readonly revision?: SnapshotRevisionAccess<HabitState>;
  executeLocal?(command: LocalHabitCommand, expected: SnapshotAuthority, authority: TaskExecutionAuthority): Promise<"saved" | "unchanged">;
  initialize(
    onPhase?: (phase: "opening" | "migration") => void
  ): Promise<HabitState>;

  replace(state: HabitState, expected?: SnapshotAuthority): Promise<void>;

  subscribe(listener: (event: HabitRepositoryEvent) => void): () => void;
}
