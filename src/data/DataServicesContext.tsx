import {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";

import type {
  ReactNode,
} from "react";

import {
  LocalStorageTaskRepository,
} from "./tasks/localStorageTaskRepository";

import {
  LocalStorageLifeGoalRepository,
  LocalStorageMonthlyOutcomeRepository,
  LocalStorageWeeklyFocusRepository,
} from "./planning/localStoragePlanningRepositories";

import type {
  AsyncPlanningRepository,
} from "./planning/asyncPlanningRepository";

import {
  PowerSyncPlanningRepository,
} from "./planning/powerSyncPlanningRepository";

import type {
  AsyncTaskRepository,
} from "./tasks/asyncTaskRepository";

import {
  PowerSyncTaskRepository,
} from "./tasks/powerSyncTaskRepository";

import {
  LocalStorageHabitRepository,
} from "./habits/localStorageHabitRepository";

import type {
  AsyncHabitRepository,
} from "./habits/asyncHabitRepository";

import {
  PowerSyncHabitRepository,
} from "./habits/powerSyncHabitRepository";

import {
  LocalStorageExecutionHistoryRepository,
} from "./execution/localStorageExecutionHistoryRepository";

import type {
  AsyncExecutionHistoryRepository,
  ExecutionHistoryPersistencePhase,
} from "./execution/asyncExecutionHistoryRepository";

import {
  PowerSyncExecutionHistoryRepository,
} from "./execution/powerSyncExecutionHistoryRepository";

import {
  LocalStorageCaptureRepository,
  LocalStorageProfileRepository,
} from "./profileCapture/localStorageProfileCaptureRepositories";

import type { AsyncProfileRepository } from "./profile/asyncProfileRepository";
import { PowerSyncProfileRepository } from "./profile/powerSyncProfileRepository";

import type {
  AsyncCaptureRepository,
} from "./captures/asyncCaptureRepository";

import {
  PowerSyncCaptureRepository,
} from "./captures/powerSyncCaptureRepository";

import {
  createLifeOSPowerSyncDatabase,
} from "./database/createLifeOSPowerSyncDatabase";

import {
  LocalStorageAtlasMemoryRepository,
} from "./atlasMemory/localStorageAtlasMemoryRepository";

import type { AsyncAtlasMemoryRepository } from "./atlasMemory/asyncAtlasMemoryRepository";
import { PowerSyncAtlasMemoryRepository } from "./atlasMemory/powerSyncAtlasMemoryRepository";

import {
  LocalStorageNotificationStateRepository,
} from "./notifications/localStorageNotificationStateRepository";

import type { AsyncNotificationStateRepository } from "./notifications/asyncNotificationStateRepository";
import { PowerSyncNotificationStateRepository } from "./notifications/powerSyncNotificationStateRepository";

import {
  ExecutionHistoryService,
} from "../services/ExecutionHistoryService";

export interface DataServices {
  taskRepository: AsyncTaskRepository;
  planningRepository: AsyncPlanningRepository;
  habitRepository: AsyncHabitRepository;
  executionHistoryRepository: AsyncExecutionHistoryRepository;
  profileRepository: AsyncProfileRepository;
  captureRepository: AsyncCaptureRepository;
  atlasMemoryRepository: AsyncAtlasMemoryRepository;
  notificationStateRepository: AsyncNotificationStateRepository;
}

interface DataServicesProviderProps {
  children: ReactNode;
  services?: DataServices;
}

const DataServicesContext = createContext<DataServices | null>(null);

let browserDataServices: DataServices | undefined;

// eslint-disable-next-line react-refresh/only-export-components
export function createUnboundBrowserDataServices(): DataServices {
  if (browserDataServices) return browserDataServices;

  const localStorageCaptureRepository = new LocalStorageCaptureRepository(
    window.localStorage,
    window
  );

  const localStorageTaskRepository = new LocalStorageTaskRepository(
    window.localStorage,
    window
  );

  const localStorageLifeGoalRepository =
    new LocalStorageLifeGoalRepository(window.localStorage, window);
  const localStorageMonthlyOutcomeRepository =
    new LocalStorageMonthlyOutcomeRepository(window.localStorage, window);
  const localStorageWeeklyFocusRepository =
    new LocalStorageWeeklyFocusRepository(window.localStorage, window);

  const powerSyncDatabase = createLifeOSPowerSyncDatabase();

  const localStorageHabitRepository = new LocalStorageHabitRepository(
    window.localStorage,
    window
  );

  browserDataServices = {
    taskRepository: new PowerSyncTaskRepository(
      powerSyncDatabase,
      localStorageTaskRepository
    ),
    planningRepository: new PowerSyncPlanningRepository(
      powerSyncDatabase,
      {
        lifeGoals: localStorageLifeGoalRepository,
        monthlyOutcomes: localStorageMonthlyOutcomeRepository,
        weeklyFocuses: localStorageWeeklyFocusRepository,
      }
    ),
    habitRepository: new PowerSyncHabitRepository(
      powerSyncDatabase,
      localStorageHabitRepository
    ),
    executionHistoryRepository: new PowerSyncExecutionHistoryRepository(
      powerSyncDatabase,
      new LocalStorageExecutionHistoryRepository(
        window.localStorage,
        window
      )
    ),
    profileRepository: new PowerSyncProfileRepository(
      powerSyncDatabase,
      new LocalStorageProfileRepository(window.localStorage, window)
    ),
    captureRepository: new PowerSyncCaptureRepository(
      powerSyncDatabase,
      localStorageCaptureRepository
    ),
    atlasMemoryRepository: new PowerSyncAtlasMemoryRepository(
      powerSyncDatabase,
      new LocalStorageAtlasMemoryRepository(window.localStorage, window)
    ),
    notificationStateRepository: new PowerSyncNotificationStateRepository(
      powerSyncDatabase,
      new LocalStorageNotificationStateRepository(
        window.localStorage,
        window
      )
    ),
  };

  return browserDataServices;
}

export function DataServicesProvider({
  children,
  services,
}: DataServicesProviderProps) {
  const resolvedServices = services ?? createUnboundBrowserDataServices();
  const [localHistoryError, setLocalHistoryError] = useState<{ services: DataServices; message: string | null }>({ services: resolvedServices, message: null });
  useEffect(() => {
    if (!resolvedServices.executionHistoryRepository.revision) return;
    let active = true;
    const stop = ExecutionHistoryService.subscribe(() => {
      if (active) setLocalHistoryError({ services: resolvedServices, message: ExecutionHistoryService.getPersistenceState().error?.message ?? null });
    });
    return () => { active = false; stop(); };
  }, [resolvedServices]);

  const [executionHistoryPersistence, setExecutionHistoryPersistence] =
    useState<{
      services: DataServices;
      phase: ExecutionHistoryPersistencePhase;
      error: string | null;
    }>({ services: resolvedServices, phase: "uninitialized", error: null });

  useEffect(() => {
    let active = true;
    ExecutionHistoryService.configureRepository(
      resolvedServices.executionHistoryRepository
    );

    void ExecutionHistoryService.initialize((phase) => {
      if (active) setExecutionHistoryPersistence({ services: resolvedServices, phase, error: null });
    }).then(() => {
      if (active) setExecutionHistoryPersistence({ services: resolvedServices, phase: "hydrated", error: null });
    }).catch((error: unknown) => {
      if (!active) return;
      const message = error instanceof Error ? error.message : String(error);
      setExecutionHistoryPersistence({ services: resolvedServices, phase: "error", error: message });
      console.error("Execution History persistence initialization failed", error);
    });

    return () => {
      active = false;
      ExecutionHistoryService.releaseRepository(resolvedServices.executionHistoryRepository);
    };
  }, [resolvedServices]);

  const currentPersistence = executionHistoryPersistence.services === resolvedServices
    ? executionHistoryPersistence : { phase: "uninitialized", error: null };
  if (currentPersistence.phase !== "hydrated") {
    return (
      <div
        className="flex min-h-dvh items-center justify-center bg-slate-950 px-6 text-center text-sm text-slate-400"
        role={currentPersistence.phase === "error" ? "alert" : "status"}
      >
        {currentPersistence.phase === "error"
          ? `Execution history could not be loaded. ${currentPersistence.error ?? "Reload LifeOS to try again."}`
          : "Loading your activity history…"}
      </div>
    );
  }

  return (
    <DataServicesContext.Provider value={resolvedServices}>
      {localHistoryError.services === resolvedServices && localHistoryError.message && <p role="alert" className="px-4 py-2 text-sm text-lifeos-text-secondary">{localHistoryError.message}</p>}
      {children}
    </DataServicesContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useDataServices(): DataServices {
  const services = useContext(DataServicesContext);
  if (!services) {
    throw new Error(
      "useDataServices must be used inside DataServicesProvider"
    );
  }

  return services;
}
