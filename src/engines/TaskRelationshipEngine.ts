import type {
  LifeGoal,
  MonthlyTarget,
  Task,
  WeeklyTarget,
} from "../shared/types";

export type TaskRelationshipScope =
  | "standalone"
  | "weekly"
  | "personal"
  | "goal";

export interface TaskRelationshipState {
  lifeGoals: LifeGoal[];
  monthlyTargets: MonthlyTarget[];
  weeklyTargets: WeeklyTarget[];
  tasks: Task[];
}

export interface TaskRelationship {
  task: Task;

  weeklyTarget?: WeeklyTarget;

  monthlyTarget?: MonthlyTarget;

  lifeGoal?: LifeGoal;

  scope: TaskRelationshipScope;
}

export class TaskRelationshipEngine {
  /** Shared relationship semantics for callers that already have indexed canonical references. */
  static resolveTask(
    task: Task,
    lookup: {
      week(id: number): WeeklyTarget | undefined;
      month(id: number): MonthlyTarget | undefined;
      goal(id: number): LifeGoal | undefined;
    }
  ): TaskRelationship {
    const weeklyTarget = task.weeklyTargetId === undefined ? undefined : lookup.week(task.weeklyTargetId);
    if (!weeklyTarget) return { task, scope: "standalone" };
    const monthlyTarget = weeklyTarget.monthlyTargetId === undefined ? undefined : lookup.month(weeklyTarget.monthlyTargetId);
    if (!monthlyTarget) return { task, weeklyTarget, scope: "weekly" };
    const lifeGoal = monthlyTarget.goalId === undefined ? undefined : lookup.goal(monthlyTarget.goalId);
    return lifeGoal ? { task, weeklyTarget, monthlyTarget, lifeGoal, scope: "goal" }
      : { task, weeklyTarget, monthlyTarget, scope: "personal" };
  }

  static resolve(
    state: TaskRelationshipState,
    taskId: number
  ): TaskRelationship | null {
    const task =
      state.tasks.find(
        (item) =>
          item.id === taskId
      );

    return task ? this.resolveTask(task, {
      week: id => state.weeklyTargets.find(item => item.id === id),
      month: id => state.monthlyTargets.find(item => item.id === id),
      goal: id => state.lifeGoals.find(item => item.id === id),
    }) : null;
  }

  static resolveAll(
    state: TaskRelationshipState
  ): TaskRelationship[] {
    return state.tasks.map(
      (task) =>
        this.resolve(
          state,
          task.id
        )
    ).filter(
      (
        relationship
      ): relationship is TaskRelationship =>
        relationship !== null
    );
  }

  static getStandaloneTasks(
    state: TaskRelationshipState
  ): Task[] {
    return this.resolveAll(
      state
    )
      .filter(
        (relationship) =>
          relationship.scope ===
          "standalone"
      )
      .map(
        (relationship) =>
          relationship.task
      );
  }

  static getWeeklyTasks(
    state: TaskRelationshipState
  ): Task[] {
    return this.resolveAll(
      state
    )
      .filter(
        (relationship) =>
          relationship.scope ===
          "weekly"
      )
      .map(
        (relationship) =>
          relationship.task
      );
  }

  static getPersonalPlannerTasks(
    state: TaskRelationshipState
  ): Task[] {
    return this.resolveAll(
      state
    )
      .filter(
        (relationship) =>
          relationship.scope ===
          "personal"
      )
      .map(
        (relationship) =>
          relationship.task
      );
  }

  static getGoalPlannerTasks(
    state: TaskRelationshipState
  ): Task[] {
    return this.resolveAll(
      state
    )
      .filter(
        (relationship) =>
          relationship.scope ===
          "goal"
      )
      .map(
        (relationship) =>
          relationship.task
      );
  }

  static getTasksForWeeklyTarget(
    state: TaskRelationshipState,
    weeklyTargetId: number
  ): Task[] {
    return state.tasks.filter(
      (task) =>
        task.weeklyTargetId ===
        weeklyTargetId
    );
  }

  static getTasksForMonthlyTarget(
    state: TaskRelationshipState,
    monthlyTargetId: number
  ): Task[] {
    const weeklyTargetIds =
      new Set(
        state.weeklyTargets
          .filter(
            (target) =>
              target.monthlyTargetId ===
              monthlyTargetId
          )
          .map(
            (target) =>
              target.id
          )
      );

    return state.tasks.filter(
      (task) =>
        task.weeklyTargetId !==
          undefined &&
        weeklyTargetIds.has(
          task.weeklyTargetId
        )
    );
  }

  static getTasksForLifeGoal(
    state: TaskRelationshipState,
    goalId: number
  ): Task[] {
    const monthlyTargetIds =
      new Set(
        state.monthlyTargets
          .filter(
            (target) =>
              target.goalId ===
              goalId
          )
          .map(
            (target) =>
              target.id
          )
      );

    const weeklyTargetIds =
      new Set(
        state.weeklyTargets
          .filter(
            (target) =>
              target.monthlyTargetId !==
                undefined &&
              monthlyTargetIds.has(
                target.monthlyTargetId
              )
          )
          .map(
            (target) =>
              target.id
          )
      );

    return state.tasks.filter(
      (task) =>
        task.weeklyTargetId !==
          undefined &&
        weeklyTargetIds.has(
          task.weeklyTargetId
        )
    );
  }
}
