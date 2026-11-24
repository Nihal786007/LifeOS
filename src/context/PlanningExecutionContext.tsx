// ==========================================
// LifeOS Planning Execution Context
// Version: 5.1
// ==========================================

import {
  createContext,
  useContext,
  useSyncExternalStore,
} from "react";

import { useOptionalWorkspace } from "../workspace/workspaceContext";
import { useDataServices } from "../data/DataServicesContext";
import type { TaskExecutionOutcome, TaskExecutionStatus } from "../data/tasks/taskExecutionBoundary";
import type { ParentExecutionCommand } from "../data/tasks/taskExecutionBoundary";
const IDLE_EXECUTION: TaskExecutionStatus = Object.freeze({ phase: "idle" });
const noExecutionSubscription = () => () => undefined;
const idleExecutionSnapshot = () => IDLE_EXECUTION;

import type {
  ReactNode,
} from "react";

import {
  ExecutionCoordinator,
} from "../engines/ExecutionCoordinator";

import {
  PlanningMutationEngine,
} from "../engines/PlanningMutationEngine";

import {
  GoalPlanningMutationEngine,
} from "../engines/GoalPlanningMutationEngine";

import {
  useLifeGoals,
} from "./LifeGoalsContext";

import {
  useMonthlyPlanning,
} from "./MonthlyPlanningContext";

import {
  useWeeklyPlanning,
} from "./WeeklyPlanningContext";

import {
  useTasks,
} from "./TaskContext";

import {
  usePlanningState,
} from "./PlanningStateContext";

import type {
  PlanningState,
} from "../engines/PlanningKernel";

import type {
  GoalWeeklyFocusCreationResult,
  MonthlyOutcomeCreationResult,
  MonthlyOutcomeUpdateResult,
  PersonalWeeklyFocusCreationResult,
  TaskUpdateResult,
  WeeklyFocusUpdateResult,
} from "../engines/planningMutationTypes";

import type {
  CreateLifeGoalInput,
  LifeGoalCreationResult,
  LifeGoalUpdateResult,
  UpdateLifeGoalInput,
} from "../engines/GoalPlanningMutationEngine";

import type {
  CreateTaskInput,
  UpdateTaskInput,
} from "../shared/types";
import type { TaskCreationAcceptance } from "../shared/taskMutation";

// ==========================================
// Context Type
// ==========================================

interface PlanningExecutionContextType {
  taskExecutionStatus: TaskExecutionStatus | null;
  // ========================================
  // Life Goal Planning
  // ========================================

  createLifeGoal: (
    input: CreateLifeGoalInput
  ) => LifeGoalCreationResult;

  updateLifeGoal: (
    goalId: number,
    updates: UpdateLifeGoalInput
  ) => LifeGoalUpdateResult;

  // ========================================
  // Monthly Outcome Planning
  // ========================================

  createMonthlyOutcome: (
    title: string,
    month: number,
    year: number,
    goalId?: number
  ) => MonthlyOutcomeCreationResult;

  updateMonthlyOutcomeTitle: (
    monthlyTargetId: number,
    title: string
  ) => MonthlyOutcomeUpdateResult;

  // ========================================
  // Weekly Focus Planning
  // ========================================

  createGoalWeeklyFocus: (
    title: string,
    monthlyTargetId: number,
    weekStartDate: string,
    weekEndDate: string
  ) => GoalWeeklyFocusCreationResult;

  createPersonalWeeklyFocus: (
    title: string,
    monthlyTargetId: number,
    weekStartDate: string,
    weekEndDate: string
  ) => PersonalWeeklyFocusCreationResult;

  updateWeeklyFocusTitle: (
    weeklyTargetId: number,
    title: string
  ) => WeeklyFocusUpdateResult;

  // ========================================
  // Universal Task Planning
  // ========================================

  createTask: (
    input: CreateTaskInput
  ) => TaskCreationAcceptance;

  updateTask: (
    taskId: number,
    updates: UpdateTaskInput
  ) => TaskUpdateResult;

  // ========================================
  // Task Execution
  // ========================================

  completeTask: (
    taskId: number
  ) => void | Promise<TaskExecutionOutcome>;

  uncompleteTask: (
    taskId: number
  ) => void | Promise<TaskExecutionOutcome>;

  deleteTask: (
    taskId: number
  ) => void;

  // ========================================
  // Weekly Execution
  // ========================================

  completeWeeklyTarget: (
    weeklyTargetId: number
  ) => void;

  uncompleteWeeklyTarget: (
    weeklyTargetId: number
  ) => void;

  deleteWeeklyTarget: (
    weeklyTargetId: number
  ) => void;

  // ========================================
  // Monthly Execution
  // ========================================

  completeMonthlyTarget: (
    monthlyTargetId: number
  ) => void;

  uncompleteMonthlyTarget: (
    monthlyTargetId: number
  ) => void;

  deleteMonthlyTarget: (
    monthlyTargetId: number
  ) => void;

  // ========================================
  // Life Goal Execution
  // ========================================

  completeLifeGoal: (
    goalId: number
  ) => void;

  uncompleteLifeGoal: (
    goalId: number
  ) => void;

  deleteLifeGoal: (
    goalId: number
  ) => void;
}

// ==========================================
// Context
// ==========================================

const PlanningExecutionContext =
  createContext<
    PlanningExecutionContextType | null
  >(null);

// ==========================================
// Provider
// ==========================================

export function PlanningExecutionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const workspace = useOptionalWorkspace();
  const { taskRepository, planningRepository } = useDataServices();
  const localExecution = workspace?.identity.kind === "local" ? taskRepository.execution : undefined;
  if (localExecution && localExecution.owner !== workspace?.key) throw new Error("Task execution workspace does not match");
  const taskExecutionStatus = useSyncExternalStore(localExecution?.subscribe ?? noExecutionSubscription,
    localExecution?.getStatus ?? idleExecutionSnapshot, localExecution?.getStatus ?? idleExecutionSnapshot);
  const executionLabel = taskExecutionStatus.parent ? "Planning execution" : "Task execution";
  const {
    lifeGoals,
  } = useLifeGoals();

  const {
    monthlyPlans,
  } = useMonthlyPlanning();

  const {
    weeklyTargets,
    addCalendarWeeklyTarget,
  } = useWeeklyPlanning();

  const {
    planningState,
    replacePlanningState,
  } = usePlanningState();

  const {
    tasks,
    replaceTasks,
  } = useTasks();

  // ==========================================
  // Current Planning State
  // ==========================================

  function dispatchParent(parent: ParentExecutionCommand["parent"], id: number, action: ParentExecutionCommand["action"]) {
    if (!workspace || !localExecution?.executeParent) return false;
    workspace.assertCurrent();
    const taskAuthority = taskRepository.revision?.authorityOf(tasks);
    const planAuthority = planningRepository.revision?.authorityOf(planningState);
    if (!taskAuthority || !planAuthority) throw new Error("Review the latest saved Planning and Tasks before trying again.");
    const command = { operationId: crypto.randomUUID(), parent, id, action, tasks: taskAuthority, planning: planAuthority };
    void localExecution.executeParent(command, workspace).then(outcome => {
      if (outcome.status === "unknown" && workspace.isCurrent()) {
        void localExecution.reconcileParent?.(command, workspace).catch(() => undefined);
      }
    });
    return true;
  }

  function getState(): PlanningState {
    workspace?.assertCurrent();
    if (localExecution?.getStatus().phase === "saving") throw new Error("Wait for local Task execution to settle before changing Planning");
    return {
      lifeGoals,

      monthlyTargets:
        monthlyPlans,

      weeklyTargets,

      tasks,
    };
  }

  // ==========================================
  // State Synchronization Boundary
  // ==========================================

  function applyState(
    state: PlanningState
  ) {
    const snapshot = {
      lifeGoals: state.lifeGoals,
      monthlyOutcomes: state.monthlyTargets,
      weeklyFocuses: state.weeklyTargets,
    };
    if (localExecution && state.tasks === tasks) {
      const taskDependency = taskRepository.revision?.authorityOf(tasks);
      if (!taskDependency) throw new Error("Review the latest saved Tasks before changing Planning.");
      replacePlanningState(snapshot, taskDependency);
      return true;
    }
    replacePlanningState(snapshot);

    return replaceTasks(
      state.tasks
    );
  }

  // ==========================================
  // Life Goal Planning
  // ==========================================

  function createLifeGoal(
    input: CreateLifeGoalInput
  ): LifeGoalCreationResult {
    const result =
      GoalPlanningMutationEngine.createGoal(
        getState(),
        input
      );

    if (
      result.created
    ) {
      applyState(
        result.state
      );
    }

    return result;
  }

  function updateLifeGoal(
    goalId: number,
    updates: UpdateLifeGoalInput
  ): LifeGoalUpdateResult {
    const result =
      GoalPlanningMutationEngine.updateGoal(
        getState(),
        goalId,
        updates
      );

    if (
      result.updated
    ) {
      applyState(
        result.state
      );
    }

    return result;
  }

  // ==========================================
  // Monthly Outcome Planning
  // ==========================================

  function createMonthlyOutcome(
    title: string,
    month: number,
    year: number,
    goalId?: number
  ): MonthlyOutcomeCreationResult {
    const result =
      PlanningMutationEngine.createMonthlyOutcome(
        getState(),
        title,
        month,
        year,
        goalId
      );

    if (
      result.created
    ) {
      applyState(
        result.state
      );
    }

    return result;
  }

  function updateMonthlyOutcomeTitle(
    monthlyTargetId: number,
    title: string
  ): MonthlyOutcomeUpdateResult {
    const result =
      PlanningMutationEngine.updateMonthlyOutcomeTitle(
        getState(),
        monthlyTargetId,
        title
      );

    if (
      result.updated
    ) {
      applyState(
        result.state
      );
    }

    return result;
  }

  // ==========================================
  // Weekly Focus Planning
  // ==========================================

  function createGoalWeeklyFocus(
    title: string,
    monthlyTargetId: number,
    weekStartDate: string,
    weekEndDate: string
  ): GoalWeeklyFocusCreationResult {
    const validation =
      PlanningMutationEngine.validateGoalWeeklyFocus(
        getState(),
        title,
        monthlyTargetId,
        weekStartDate,
        weekEndDate
      );

    if (
      validation.status !==
      "available"
    ) {
      return {
        status:
          validation.status,

        created:
          false,

        message:
          validation.message,

        ownerMonth:
          validation.ownerMonth,

        ownerYear:
          validation.ownerYear,

        ownerMonthlyTargetId:
          validation.ownerMonthlyTargetId,

        existingWeeklyTargetId:
          validation.existingWeeklyTargetId,
      };
    }

    if (
      !validation.title
    ) {
      return {
        status:
          "invalid_title",

        created:
          false,

        message:
          "Weekly Focus title cannot be empty.",
      };
    }

    addCalendarWeeklyTarget(
      validation.title,
      monthlyTargetId,
      weekStartDate,
      weekEndDate
    );

    return {
      status:
        "created",

      created:
        true,

      message:
        "Weekly Focus created successfully.",

      ownerMonth:
        validation.ownerMonth,

      ownerYear:
        validation.ownerYear,

      ownerMonthlyTargetId:
        validation.ownerMonthlyTargetId,
    };
  }

  function createPersonalWeeklyFocus(
    title: string,
    monthlyTargetId: number,
    weekStartDate: string,
    weekEndDate: string
  ): PersonalWeeklyFocusCreationResult {
    const validation =
      PlanningMutationEngine.validatePersonalWeeklyFocus(
        getState(),
        title,
        monthlyTargetId,
        weekStartDate,
        weekEndDate
      );

    if (
      validation.status !==
      "available"
    ) {
      return {
        status:
          validation.status,

        created:
          false,

        message:
          validation.message,

        ownerMonth:
          validation.ownerMonth,

        ownerYear:
          validation.ownerYear,

        ownerMonthlyTargetId:
          validation.ownerMonthlyTargetId,

        existingWeeklyTargetId:
          validation.existingWeeklyTargetId,
      };
    }

    if (
      !validation.title
    ) {
      return {
        status:
          "invalid_title",

        created:
          false,

        message:
          "Weekly Focus title cannot be empty.",
      };
    }

    const ownerMonthlyTargetId =
      validation.ownerMonthlyTargetId ??
      monthlyTargetId;

    addCalendarWeeklyTarget(
      validation.title,
      ownerMonthlyTargetId,
      weekStartDate,
      weekEndDate
    );

    return {
      status:
        "created",

      created:
        true,

      message:
        "Personal Weekly Focus created successfully.",

      ownerMonth:
        validation.ownerMonth,

      ownerYear:
        validation.ownerYear,

      ownerMonthlyTargetId,
    };
  }

  function updateWeeklyFocusTitle(
    weeklyTargetId: number,
    title: string
  ): WeeklyFocusUpdateResult {
    const result =
      PlanningMutationEngine.updateWeeklyFocusTitle(
        getState(),
        weeklyTargetId,
        title
      );

    if (
      result.updated
    ) {
      applyState(
        result.state
      );
    }

    return result;
  }

  // ==========================================
  // Universal Task Planning
  // ==========================================

  function createTask(
    input: CreateTaskInput
  ): TaskCreationAcceptance {
    const result =
      PlanningMutationEngine.createTask(
        getState(),
        input
      );

    if (
      !result.created || !result.task
    ) {
      return { status: "rejected" };
    }

    const accepted = applyState(
      result.state
    );
    return accepted ? { status: "accepted", taskId: result.task.id } : { status: "rejected" };
  }

  function updateTask(
    taskId: number,
    updates: UpdateTaskInput
  ): TaskUpdateResult {
    const result =
      PlanningMutationEngine.updateTask(
        getState(),
        taskId,
        updates
      );

    if (
      result.updated
    ) {
      applyState(
        result.state
      );
    }

    return result;
  }

  // ==========================================
  // Task Execution
  // ==========================================

  function completeTask(
    taskId: number
  ) {
    workspace?.assertCurrent();
    if (localExecution && workspace) return localExecution.execute({ operationId: crypto.randomUUID(), taskId, completed: true }, workspace);
    const result =
      ExecutionCoordinator.completeTask(
        getState(),
        taskId
      );

    applyState(
      result
    );
  }

  function uncompleteTask(
    taskId: number
  ) {
    workspace?.assertCurrent();
    if (localExecution && workspace) return localExecution.execute({ operationId: crypto.randomUUID(), taskId, completed: false }, workspace);
    const result =
      ExecutionCoordinator.uncompleteTask(
        getState(),
        taskId
      );

    applyState(
      result
    );
  }

  function deleteTask(
    taskId: number
  ) {
    const result =
      ExecutionCoordinator.deleteTask(
        getState(),
        taskId
      );

    applyState(
      result
    );
  }

  // ==========================================
  // Weekly Execution
  // ==========================================

  function completeWeeklyTarget(
    weeklyTargetId: number
  ) {
    if (dispatchParent("week", weeklyTargetId, "complete")) return;
    const result =
      ExecutionCoordinator.completeWeeklyTarget(
        getState(),
        weeklyTargetId
      );

    applyState(
      result
    );
  }

  function uncompleteWeeklyTarget(
    weeklyTargetId: number
  ) {
    if (dispatchParent("week", weeklyTargetId, "reopen")) return;
    const result =
      ExecutionCoordinator.uncompleteWeeklyTarget(
        getState(),
        weeklyTargetId
      );

    applyState(
      result
    );
  }

  function deleteWeeklyTarget(
    weeklyTargetId: number
  ) {
    if (dispatchParent("week", weeklyTargetId, "delete")) return;
    const result =
      ExecutionCoordinator.deleteWeeklyTarget(
        getState(),
        weeklyTargetId
      );

    applyState(
      result
    );
  }

  // ==========================================
  // Monthly Execution
  // ==========================================

  function completeMonthlyTarget(
    monthlyTargetId: number
  ) {
    if (dispatchParent("month", monthlyTargetId, "complete")) return;
    const result =
      ExecutionCoordinator.completeMonthlyTarget(
        getState(),
        monthlyTargetId
      );

    applyState(
      result
    );
  }

  function uncompleteMonthlyTarget(
    monthlyTargetId: number
  ) {
    if (dispatchParent("month", monthlyTargetId, "reopen")) return;
    const result =
      ExecutionCoordinator.uncompleteMonthlyTarget(
        getState(),
        monthlyTargetId
      );

    applyState(
      result
    );
  }

  function deleteMonthlyTarget(
    monthlyTargetId: number
  ) {
    if (dispatchParent("month", monthlyTargetId, "delete")) return;
    const result =
      ExecutionCoordinator.deleteMonthlyTarget(
        getState(),
        monthlyTargetId
      );

    applyState(
      result
    );
  }

  // ==========================================
  // Life Goal Execution
  // ==========================================

  function completeLifeGoal(
    goalId: number
  ) {
    if (dispatchParent("goal", goalId, "complete")) return;
    const result =
      ExecutionCoordinator.completeLifeGoal(
        getState(),
        goalId
      );

    applyState(
      result
    );
  }

  function uncompleteLifeGoal(
    goalId: number
  ) {
    if (dispatchParent("goal", goalId, "reopen")) return;
    const result =
      ExecutionCoordinator.uncompleteLifeGoal(
        getState(),
        goalId
      );

    applyState(
      result
    );
  }

  function deleteLifeGoal(
    goalId: number
  ) {
    if (dispatchParent("goal", goalId, "delete")) return;
    const result =
      ExecutionCoordinator.deleteLifeGoal(
        getState(),
        goalId
      );

    applyState(
      result
    );
  }

  // ==========================================
  // Provider
  // ==========================================

  return (
    <PlanningExecutionContext.Provider
      value={{
        taskExecutionStatus: localExecution ? taskExecutionStatus : null,
        createLifeGoal,
        updateLifeGoal,

        createMonthlyOutcome,
        updateMonthlyOutcomeTitle,

        createGoalWeeklyFocus,
        createPersonalWeeklyFocus,
        updateWeeklyFocusTitle,

        createTask,
        updateTask,

        completeTask,
        uncompleteTask,
        deleteTask,

        completeWeeklyTarget,
        uncompleteWeeklyTarget,
        deleteWeeklyTarget,

        completeMonthlyTarget,
        uncompleteMonthlyTarget,
        deleteMonthlyTarget,

        completeLifeGoal,
        uncompleteLifeGoal,
        deleteLifeGoal,
      }}
    >
      {localExecution && taskExecutionStatus.phase !== "idle" && <p role={taskExecutionStatus.phase === "failed" || taskExecutionStatus.phase === "unknown" ? "alert" : "status"} className="px-4 py-2 text-sm text-lifeos-text-secondary">
        {taskExecutionStatus.phase === "saving" ? `Saving ${executionLabel}…` : taskExecutionStatus.phase === "failed" ? `${executionLabel} was not saved. Existing saved data was preserved.` : taskExecutionStatus.phase === "unknown" ? `${executionLabel} may have completed. Reconcile the operation before retrying.` : taskExecutionStatus.phase === "recovered" ? `Previously committed ${executionLabel} was verified on this device.` : `${executionLabel} saved on this device.`}
      </p>}
      {children}
    </PlanningExecutionContext.Provider>
  );
}

// ==========================================
// Hook
// ==========================================

// eslint-disable-next-line react-refresh/only-export-components
export function usePlanningExecution() {
  const context =
    useContext(
      PlanningExecutionContext
    );

  if (!context) {
    throw new Error(
      "usePlanningExecution must be used inside PlanningExecutionProvider"
    );
  }

  return context;
}
