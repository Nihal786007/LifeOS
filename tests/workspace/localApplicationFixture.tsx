import { useLayoutEffect } from "react";
import { useTasks } from "../../src/context/TaskContext";
import { usePlanningExecution } from "../../src/context/PlanningExecutionContext";
import { useAtlasCanonicalState } from "../../src/atlas/state/useAtlasCanonicalState";
import { AtlasIntelligenceCoordinator } from "../../src/atlas/coordinator/atlasIntelligenceCoordinator";
import { DailyBriefEngine } from "../../src/atlas/dailyBrief/dailyBriefEngine";
import { RecommendationEngine } from "../../src/atlas/recommendations/recommendationEngine";
import UniversalTaskTable from "../../src/components/tasks/UniversalTaskTable";
import MonthlyHabitCalendar from "../../src/components/habits/MonthlyHabitCalendar";

export function LocalApplicationFixture({ inspect }: { inspect: (value: {
  state: ReturnType<typeof useAtlasCanonicalState>;
  report: ReturnType<AtlasIntelligenceCoordinator["createReport"]>;
  brief: ReturnType<DailyBriefEngine["create"]>;
  recommendations: ReturnType<RecommendationEngine["create"]>;
}) => void }) {
  const { tasks } = useTasks();
  const planning = usePlanningExecution();
  const state = useAtlasCanonicalState();
  const report = new AtlasIntelligenceCoordinator().createReport(state);
  const brief = new DailyBriefEngine().create(report);
  const recommendations = new RecommendationEngine().create(report);
  useLayoutEffect(() => { inspect({ state, report, brief, recommendations }); });
  return <>
    <UniversalTaskTable tasks={tasks} onToggle={id => {
      if (tasks.find(task => task.id === id)?.completed) planning.uncompleteTask(id);
      else planning.completeTask(id);
    }} />
    <MonthlyHabitCalendar />
  </>;
}
