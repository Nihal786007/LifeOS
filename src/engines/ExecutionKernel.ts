// ==========================================
// LifeOS Execution Kernel
// Kernel v4.0
// ==========================================

import { PlanningKernel } from "./PlanningKernel.ts";
import { PlanningTransitionEngine } from "./PlanningTransitionEngine.ts";
import { XPAutomationEngine } from "./XPAutomationEngine.ts";

import { ExecutionHistoryService } from "../services/ExecutionHistoryService.ts";

import type {
  ExecutionResult,
  ExecutionState,
} from "../services/ExecutionService";
import type { ExecutionRecord } from "../shared/execution";

export class ExecutionKernel {
  // ==========================================
  // Execute Kernel
  // ==========================================

  static execute(
    result: ExecutionResult,
    previousState?: ExecutionState
  ): ExecutionResult {
    if (result.executionRecords.length === 0) return result;
    const prepared = this.prepare(result, previousState, ExecutionHistoryService.getAll());
    ExecutionHistoryService.append(prepared.executionRecords);
    return prepared;
  }

  /** Same canonical rules, explicit committed History, no persistence side effects.
   * The trusted local unit of work owns the enclosing native transaction. */
  static prepare(
    result: ExecutionResult,
    previousState: ExecutionState | undefined,
    executionHistory: ExecutionRecord[]
  ): ExecutionResult {
    if (result.executionRecords.length === 0) {
      return result;
    }

    // ==========================================
    // Planning Recalculation
    // ==========================================

    const planningState =
      PlanningKernel.recalculateAll({
        lifeGoals: result.lifeGoals,
        monthlyTargets: result.monthlyTargets,
        weeklyTargets: result.weeklyTargets,
        tasks: result.tasks,
      });

    // ==========================================
    // Automatic Planning Transitions
    // ==========================================

    if (previousState) {
      const transitionRecords =
        PlanningTransitionEngine.detectTransitions(
          previousState,
          planningState,
          result.executionRecords
        );

      result.executionRecords = [
        ...result.executionRecords,
        ...transitionRecords,
      ];
    }

    // ==========================================
    // Apply Planning State
    // ==========================================

    result.lifeGoals =
      planningState.lifeGoals;

    result.monthlyTargets =
      planningState.monthlyTargets;

    result.weeklyTargets =
      planningState.weeklyTargets;

    result.tasks =
      planningState.tasks;

    // ==========================================
    // XP Automation
    // ==========================================

    const xpResult =
      XPAutomationEngine.process(
        result.executionRecords,
        executionHistory
      );

    result.executionRecords =
      xpResult.records;

    // ==========================================
    // Prepared Final Execution History
    // ==========================================

    // The caller commits the complete prepared result at its persistence boundary.

    // ==========================================
    // Future Execution Consumers
    // ==========================================

    // Achievement automation
    // Timeline / Life Calendar
    // Notifications
    // Analytics
    // ATLAS

    return result;
  }
}
