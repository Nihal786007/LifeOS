import type { ReactNode } from "react";
import { AppProvider } from "../context/AppContext";
import { TaskProvider } from "../context/TaskContext";
import { PlanningStateProvider } from "../context/PlanningStateContext";
import { LifeGoalsProvider } from "../context/LifeGoalsContext";
import { MonthlyPlanningProvider } from "../context/MonthlyPlanningContext";
import { WeeklyPlanningProvider } from "../context/WeeklyPlanningContext";
import { XPProvider } from "../context/XPContext";
import { HabitProvider } from "../context/HabitContext";
import { HabitExecutionProvider } from "../context/HabitExecutionContext";
import { PlanningExecutionProvider } from "../context/PlanningExecutionContext";
import { DataServicesProvider } from "../data/DataServicesContext";
import type { DataServices } from "../data/DataServicesContext";
import { WorkspaceProvider } from "../workspace/WorkspaceProvider";
import { workspaceKey } from "../workspace/workspaceIdentity";
import type { WorkspaceIdentity } from "../workspace/workspaceIdentity";

/** Domain composition only; cloud callers remain behind AuthDataBoundary.
 * One canonical root per JavaScript realm: the History service is shared.
 */
export function CanonicalProviders({ identity, services, children }: {
  identity: WorkspaceIdentity; services: DataServices; children: ReactNode;
}) {
  return <WorkspaceProvider key={workspaceKey(identity)} identity={identity} services={services}>
    <DataServicesProvider services={services}>
      <AppProvider><TaskProvider><PlanningStateProvider><LifeGoalsProvider>
        <MonthlyPlanningProvider><WeeklyPlanningProvider><XPProvider><HabitProvider>
          <HabitExecutionProvider><PlanningExecutionProvider>
            {children}
          </PlanningExecutionProvider></HabitExecutionProvider>
        </HabitProvider></XPProvider></WeeklyPlanningProvider></MonthlyPlanningProvider>
      </LifeGoalsProvider></PlanningStateProvider></TaskProvider></AppProvider>
    </DataServicesProvider>
  </WorkspaceProvider>;
}
