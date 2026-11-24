import { HabitExecutionContext } from "./habitExecutionContextValue";
import { guardWorkspaceCallbacks, useOptionalWorkspace } from "../workspace/workspaceContext";
import { useDataServices } from "../data/DataServicesContext";
import { useState } from "react";
// ==========================================
// LifeOS Habit Execution Context
// Version: 1.0
// ==========================================
//
// Canonical orchestration layer for
// Habits 2.0.
//
// Responsibilities:
// - Create habits
// - Update habits
// - Archive habits
// - Restore habits
// - Delete habits
// - Complete habits on exact local dates
// - Uncomplete habits on exact local dates
// - Generate IDs and timestamps
// - Replace canonical HabitContext state
// - Persist execution records
//
// IMPORTANT:
// - Does not own habit state
// - Does not calculate streaks
// - Does not own XP
// - Does not own analytics
// - Pure mutation logic stays in engines
// ==========================================


import type {
  ReactNode,
} from "react";

import {
  HabitMutationEngine,
} from "../engines/HabitMutationEngine";

import {
  HabitExecutionEngine,
} from "../engines/HabitExecutionEngine";

import {
  ExecutionHistoryService,
} from "../services/ExecutionHistoryService";

import {
  useHabits,
} from "./HabitContext";

import type {
  CreateHabitInput,
  UpdateHabitInput,
} from "../shared/habits";

// ==========================================
// Helpers
// ==========================================

function createId(): number {
  return Date.now();
}

function createSecondaryId(
  offset: number
): number {
  return (
    Date.now() +
    offset
  );
}

function now(): string {
  return new Date().toISOString();
}

// ==========================================
// Provider
// ==========================================

export function HabitExecutionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const workspace = useOptionalWorkspace();
  const { habitRepository } = useDataServices();
  const [localError, setLocalError] = useState<string | null>(null);
  const {
    habitState,
    replaceHabitState,
  } =
    useHabits();

  function executeLocal(habitId: number, date: string, completed: boolean) {
    if (workspace?.identity.kind !== "local" || !habitRepository.executeLocal) return;
    const expected = habitRepository.revision?.authorityOf(habitState);
    if (!expected) {
      setLocalError("Review saved Habits before trying again.");
      return Promise.resolve(false);
    }
    setLocalError(null);
    return habitRepository.executeLocal({ habitId, date, completed }, expected, workspace).then(() => workspace.isCurrent()).catch(() => {
      if (workspace.isCurrent()) setLocalError("Habit update was not confirmed. Review saved Habits before trying again.");
      return false;
    });
  }

  // ========================================
  // Definition Mutations
  // ========================================

  function createHabit(
    input: CreateHabitInput
  ) {
    const timestamp =
      now();

    const nextState =
      HabitMutationEngine.createHabit(
        habitState,
        {
          id:
            createId(),

          createdAt:
            timestamp,

          input,
        }
      );

    if (
      nextState ===
      habitState
    ) {
      return;
    }

    replaceHabitState(
      nextState
    );
  }

  function updateHabit(
    habitId: number,
    input: UpdateHabitInput
  ) {
    const nextState =
      HabitMutationEngine.updateHabit(
        habitState,
        {
          habitId,

          updatedAt:
            now(),

          input,
        }
      );

    if (
      nextState ===
      habitState
    ) {
      return;
    }

    replaceHabitState(
      nextState
    );
  }

  function archiveHabit(
    habitId: number
  ) {
    const timestamp =
      now();

    const nextState =
      HabitMutationEngine.archiveHabit(
        habitState,
        {
          habitId,

          archivedAt:
            timestamp,
        }
      );

    if (
      nextState ===
      habitState
    ) {
      return;
    }

    replaceHabitState(
      nextState
    );
  }

  function restoreHabit(
    habitId: number
  ) {
    const nextState =
      HabitMutationEngine.restoreHabit(
        habitState,
        {
          habitId,

          updatedAt:
            now(),
        }
      );

    if (
      nextState ===
      habitState
    ) {
      return;
    }

    replaceHabitState(
      nextState
    );
  }

  function deleteHabit(
    habitId: number
  ) {
    const nextState =
      HabitMutationEngine.deleteHabit(
        habitState,
        habitId
      );

    if (
      nextState ===
      habitState
    ) {
      return;
    }

    replaceHabitState(
      nextState
    );
  }

  // ========================================
  // Completion Execution
  // ========================================

  function completeHabit(
    habitId: number,
    date: string
  ) {
    const local = executeLocal(habitId, date, true);
    if (local) return local;
    const timestamp =
      now();

    const baseId =
      createId();

    const result =
      HabitExecutionEngine.completeHabit(
        habitState,
        {
          habitId,

          date,

          completionId:
            baseId,

          executionRecordId:
            createSecondaryId(
              1
            ),

          completedAt:
            timestamp,
        }
      );

    if (
      result.executionRecords.length ===
      0
    ) {
      return;
    }

    replaceHabitState(
      result.habitState
    );

    ExecutionHistoryService.append(
      result.executionRecords
    );
  }

  function uncompleteHabit(
    habitId: number,
    date: string
  ) {
    const local = executeLocal(habitId, date, false);
    if (local) return local;
    const result =
      HabitExecutionEngine.uncompleteHabit(
        habitState,
        {
          habitId,

          date,

          executionRecordId:
            createId(),

          createdAt:
            now(),
        }
      );

    if (
      result.executionRecords.length ===
      0
    ) {
      return;
    }

    replaceHabitState(
      result.habitState
    );

    ExecutionHistoryService.append(
      result.executionRecords
    );
  }

  function toggleHabit(
    habitId: number,
    date: string
  ) {
    const completed =
      HabitExecutionEngine.isCompleted(
        habitState,
        habitId,
        date
      );

    if (completed) {
      uncompleteHabit(
        habitId,
        date
      );

      return;
    }

    completeHabit(
      habitId,
      date
    );
  }

  return (
    <HabitExecutionContext.Provider
      value={guardWorkspaceCallbacks(workspace, {
        createHabit,

        updateHabit,

        archiveHabit,

        restoreHabit,

        deleteHabit,

        completeHabit,

        uncompleteHabit,

        toggleHabit,
      })}
    >
      {localError && <p role="alert">{localError}</p>}
      {children}
    </HabitExecutionContext.Provider>
  );
}
