import { composeDailyPlan } from "../../atlas/dailyPlan/composeDailyPlan";
import type { AtlasAIOrchestrator } from "../../atlas/orchestration/AtlasAIOrchestrator";
import { buildLifeSnapshot, primeClock } from "../../atlas/prime/lifeSnapshot";
import { primeDate } from "../../atlas/prime/planningInputs";
import { buildRollingPlan } from "../../atlas/prime/rollingPlan";
import { scheduleDay } from "../../atlas/prime/scheduler";
import type { AtlasCanonicalState } from "../../atlas/state/types";
import { localAtlasPlanningRepository } from "../../data/local/localAtlasPlanningRepository";
import type { WorkspaceScope } from "../../workspace/workspaceContext";
import type { PersonalWorkspace } from "../personalRegistry";
import { eveningBrief, habitLine, morningBrief, planDetails, rollingBrief, scenarioBrief } from "./echoBriefing";
import type { EchoIntent } from "./echoIntent";

type BriefingIntent = Exclude<EchoIntent, { kind: "navigate" }>;

export async function readEchoWorkspace(intent: BriefingIntent, base: AtlasCanonicalState,
  workspace: PersonalWorkspace, scope: WorkspaceScope, orchestrator: Pick<AtlasAIOrchestrator, "buildDeterministicPackage">) {
  scope.assertCurrent();
  const now = new Date();
  const clock = primeClock(now);
  const services = workspace.services;
  const history = await services.executionHistoryRepository!.readCurrent();
  scope.assertCurrent();
  if (intent.kind === "evening") {
    return eveningBrief(history, clock.date, timestamp => primeClock(new Date(timestamp)).date);
  }
  const [tasks, habits, planning, row] = await Promise.all([
    workspace.taskRepository.readCurrent(), services.habitRepository.initialize(), services.planningRepository.initialize(),
    localAtlasPlanningRepository(workspace.database, scope).read(),
  ]);
  scope.assertCurrent();
  const state: AtlasCanonicalState = {
    ...base, capturedAt: now.toISOString(), tasks, executionHistory: history,
    habitDefinitions: habits.habits, habitCompletions: habits.completions,
    lifeGoals: planning.lifeGoals, monthlyTargets: planning.monthlyOutcomes, weeklyTargets: planning.weeklyFocuses,
  };
  const pack = orchestrator.buildDeterministicPackage(state);
  const plan = composeDailyPlan(state, pack);
  if (!plan) return "ATLAS could not verify today’s plan.";
  if (intent.kind === "habits") return habitLine(plan.habits.filter(habit => !habit.completed).length);
  const snapshot = buildLifeSnapshot(state, pack.intelligenceReport, plan, row.inputs, clock);
  const mode = row.inputs.orderPreference?.enabled ? "shorter-first" : "recommended";
  if (intent.kind === "rolling") return rollingBrief(buildRollingPlan(state, snapshot, row.inputs));
  if (intent.kind === "details") return planDetails(scheduleDay(snapshot, mode));
  if (intent.kind === "capacity") {
    // The temporary minute limit retains confirmed commitments and windows.
    const day = snapshot.userConfirmed;
    const preview = { ...snapshot, userConfirmed: {
      date: clock.date, zone: clock.zone, minutes: intent.minutes, windows: day?.windows ?? [], commitments: day?.commitments ?? [],
    } };
    return scenarioBrief(intent.minutes, scheduleDay(preview, mode));
  }
  const due = tasks.filter(task => !task.completed && primeDate(task.dueDate));
  return morningBrief(plan, snapshot, scheduleDay(snapshot, mode), due.filter(task => task.dueDate === clock.date).length,
    due.filter(task => task.dueDate! < clock.date).length);
}
