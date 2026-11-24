import { HabitEngine } from "../../engines/HabitEngine.ts";
import { TaskRelationshipEngine } from "../../engines/TaskRelationshipEngine.ts";
import type { AtlasCanonicalState } from "../state/types.ts";
import type { AtlasDeterministicReasoningPackage } from "../orchestration/types.ts";

export interface DailyPlanEvidence { path: string; explanation: string }
export interface DailyPlanTask {
  id: number; title: string; rank: number; reasons: readonly string[];
  due: "overdue" | "today" | "upcoming" | "undated" | "unknown";
  dueDate?: string;
  alignment: readonly { kind: "Weekly Focus" | "Monthly Outcome" | "Life Goal"; id: number; title: string }[];
  evidence: readonly DailyPlanEvidence[];
}
export interface AtlasDailyPlan {
  version: "1.0.0"; snapshotCapturedAt: string; date: string;
  sequence: readonly DailyPlanTask[];
  habits: readonly { id: number; name: string; completed: boolean; evidence: readonly DailyPlanEvidence[] }[];
  warnings: readonly { id: string; title: string; reasons: readonly string[]; evidence: readonly DailyPlanEvidence[] }[];
  reduceCommitments: boolean; nextStep: string;
  limitations: readonly string[];
}
function uniqueRecords<T extends { id: number }>(rows: readonly T[]): T[] {
  const counts = new Map<number, number>();
  for (const row of rows) counts.set(row.id, (counts.get(row.id) ?? 0) + 1);
  return rows.filter(row => Number.isSafeInteger(row.id) && row.id > 0 && counts.get(row.id) === 1);
}

// Canonical local-date convention: exact YYYY-MM-DD and calendar round-trip,
// matching strict proposal validation. Never normalize malformed stored dates.
function validLocalDate(value: string | undefined): value is string {
  if (value === undefined) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.getFullYear() === Number(match[1]) && date.getMonth() === Number(match[2]) - 1 && date.getDate() === Number(match[3]);
}

/** Read-only presentation composition. No scoring, clocks, providers or mutation APIs. */
export function composeDailyPlan(state: AtlasCanonicalState, trusted: AtlasDeterministicReasoningPackage): AtlasDailyPlan | null {
  const report = trusted.intelligenceReport;
  const captured = new Date(state.capturedAt);
  if (!Number.isFinite(captured.getTime()) || trusted.version !== "1.0.0" || report.version !== "1.0.0" ||
      trusted.snapshotCapturedAt !== state.capturedAt || report.snapshotCapturedAt !== state.capturedAt ||
      trusted.recommendationReport.snapshotCapturedAt !== state.capturedAt || trusted.recommendationReport.version !== "1.0.0" ||
      report.priorities.evaluatedAt !== state.capturedAt || report.risk.evaluatedAt !== state.capturedAt) return null;
  const today = [captured.getFullYear(), String(captured.getMonth() + 1).padStart(2, "0"), String(captured.getDate()).padStart(2, "0")].join("-");
  if (report.understanding.date !== today) return null;
  const canonical = { tasks: uniqueRecords(state.tasks), lifeGoals: uniqueRecords(state.lifeGoals),
    monthlyTargets: uniqueRecords(state.monthlyTargets), weeklyTargets: uniqueRecords(state.weeklyTargets) };
  const active = new Map(canonical.tasks.filter(task => !task.completed).map(task => [task.id, task]));
  const seen = new Set<number>(); let rejectedReferences = 0; let omittedReasons = false;
  const sequence: DailyPlanTask[] = [];
  for (const [index, ranked] of report.priorities.rankedTasks.entries()) {
    const task = active.get(ranked.taskId);
    if (!task || seen.has(task.id)) { rejectedReferences++; continue; }
    seen.add(task.id);
    if (sequence.length >= 3) continue;
    const relationship = TaskRelationshipEngine.resolve(canonical, task.id);
    const alignment: DailyPlanTask["alignment"][number][] = [];
    const evidence: DailyPlanEvidence[] = [{ path: `priorities.rankedTasks[${index}]`, explanation: "Order from the existing Priority Engine; relationship explanations checked against unique canonical references." },
      { path: `tasks[id=${task.id}]`, explanation: "Current incomplete canonical task; title is read from this record." }];
    if (relationship?.weeklyTarget) {
      alignment.push({ kind: "Weekly Focus", id: relationship.weeklyTarget.id, title: relationship.weeklyTarget.title });
      evidence.push({ path: `tasks[id=${task.id}].weeklyTargetId`, explanation: "Recorded link to this Weekly Focus." });
    }
    if (relationship?.monthlyTarget) {
      alignment.push({ kind: "Monthly Outcome", id: relationship.monthlyTarget.id, title: relationship.monthlyTarget.title });
      evidence.push({ path: `weeklyTargets[id=${relationship.weeklyTarget!.id}].monthlyTargetId`, explanation: "Recorded Weekly Focus to Monthly Outcome link." });
    }
    if (relationship?.lifeGoal) {
      alignment.push({ kind: "Life Goal", id: relationship.lifeGoal.id, title: relationship.lifeGoal.title });
      evidence.push({ path: `monthlyTargets[id=${relationship.monthlyTarget!.id}].goalId`, explanation: "Recorded Monthly Outcome to Life Goal link." });
    }
    const hasValidDate = validLocalDate(task.dueDate);
    const unsupportedReasons = new Set(ranked.contributions.filter(item =>
      (item.ruleId === "weekly-alignment" && !relationship?.weeklyTarget) ||
      (item.ruleId === "monthly-alignment" && !relationship?.monthlyTarget) ||
      (item.ruleId === "goal-alignment" && !relationship?.lifeGoal)
    ).map(item => item.reason));
    if (unsupportedReasons.size) omittedReasons = true;
    const invalidDateReasons = new Set(ranked.contributions.filter(item => !hasValidDate &&
      ["overdue", "due-today", "due-soon", "due-this-week"].includes(item.ruleId)).map(item => item.reason));
    const reasons = ranked.reasons.filter(reason => !unsupportedReasons.has(reason) && !invalidDateReasons.has(reason));
    if (task.dueDate !== undefined && !hasValidDate) evidence.push({ path: `tasks[id=${task.id}].dueDate`,
      explanation: "The stored due date is not a valid canonical local date. Its deadline is unknown; date-based explanations were omitted without changing priority order." });
    const contribution = (rule: string) => ranked.contributions.some(item => item.ruleId === rule);
    sequence.push({ id: task.id, title: task.title, rank: ranked.rank, reasons, alignment, evidence,
      due: task.dueDate === undefined ? "undated" : !hasValidDate ? "unknown" :
        contribution("overdue") ? "overdue" : contribution("due-today") ? "today" : task.dueDate! > today ? "upcoming" : "unknown",
      ...(hasValidDate ? { dueDate: task.dueDate } : {}) });
  }
  const habitState = { habits: uniqueRecords(state.habitDefinitions), completions: [...state.habitCompletions] };
  const habits = habitState.habits.filter(habit => !habit.archived && HabitEngine.isScheduledForDate(habit, today)).map(habit => ({
    id: habit.id, name: habit.name, completed: HabitEngine.isCompletedOnDate(habitState, habit.id, today),
    evidence: [{ path: `habitDefinitions[id=${habit.id}]`, explanation: `HabitEngine confirms this habit is scheduled on ${today}.` },
      { path: `habitCompletions[habitId=${habit.id},date=${today}]`, explanation: "Completion is resolved through the canonical HabitEngine, not an inferred missed day." }],
  }));
  const unknownTaskDeadlines = canonical.tasks.some(task => !task.completed && task.dueDate !== undefined && !validLocalDate(task.dueDate));
  // The engine's aggregate may include calendar-rollover dates. Do not repeat
  // that deadline claim or recompute its threshold from a different dataset.
  const warnings = report.risk.findings.flatMap((risk, index) =>
    unknownTaskDeadlines && risk.ruleId === "overdue-task-backlog" ? [] : [{ id: risk.ruleId, title: risk.title, reasons: [...risk.reasons],
      evidence: [{ path: `risk.findings[${index}]`, explanation: "Existing Risk/Drift finding; no new threshold or severity calculation." }] }]);
  const reduceCommitments = report.risk.findings.some(risk => risk.category === "capacity");
  const capacityAdvice = trusted.recommendationReport.recommendations.find(item => item.category === "reduce-overload");
  const limitations = ["Task durations and free time aren’t available in this plan. This is a suggested order, not a timed schedule.",
    "Calendar availability is not assessed here. Check your calendar before committing to a time.",
    "Today follows this device’s local date, consistent with the existing ATLAS engines."];
  if (rejectedReferences) limitations.push("Some ranked references were missing, completed or ambiguous and were left out.");
  if (omittedReasons) limitations.push("Unsupported relationship explanations were omitted. The existing priority order is unchanged.");
  if (unknownTaskDeadlines) limitations.push("Some task deadlines are unknown. Any aggregate overdue-task warning is withheld because its date evidence cannot be verified.");
  return {
    version: "1.0.0", snapshotCapturedAt: state.capturedAt, date: today, sequence, habits, warnings, reduceCommitments, limitations,
    nextStep: reduceCommitments ? capacityAdvice?.suggestedAction ?? "Review your current commitments before adding more." :
      sequence[0] ? "Start with the first task, then reassess before moving to the next." :
      habits.some(habit => !habit.completed) ? "Choose one of today’s unfinished habits as your next step." :
      "Choose one small task that supports what matters to you. Nothing will be added automatically.",
  };
}
