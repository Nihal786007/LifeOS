import type { DataServices } from "../DataServicesContext";
import type { WorkspaceIdentity } from "../../workspace/workspaceIdentity";
import { LocalWorkspaceDatabase } from "./localWorkspaceDatabase.ts";
import type { LocalDatabaseOptions } from "./localWorkspaceDatabase";
import { IndexedDBCaptureRepository } from "./indexedDBCaptureRepository.ts";
import { LocalTaskExecution } from "./localTaskExecution.ts";
import { LocalFocusSession } from "./localFocusSession.ts";
import { IndexedDBTaskRepository, IndexedDBPlanningRepository, IndexedDBHabitRepository, IndexedDBExecutionHistoryRepository,
  IndexedDBProfileRepository, IndexedDBAtlasMemoryRepository, IndexedDBNotificationStateRepository } from "./indexedDBCanonicalRepositories.ts";

/** Explicit injection only. Never called by authenticated startup or a public local route. */
export function createLocalDataServices(identity: WorkspaceIdentity, options: LocalDatabaseOptions = {}) {
  const database = new LocalWorkspaceDatabase(identity, options);
  const execution = new LocalTaskExecution(database, async () => {
    await Promise.all([taskRepository.scope.read(async () => undefined), planningRepository.scope.read(async () => undefined), executionHistoryRepository.scope.read(async () => undefined)]);
  });
  const taskRepository = new IndexedDBTaskRepository(database, execution);
  const planningRepository = new IndexedDBPlanningRepository(database);
  const habitRepository = new IndexedDBHabitRepository(database);
  const executionHistoryRepository = new IndexedDBExecutionHistoryRepository(database);
  const profileRepository = new IndexedDBProfileRepository(database);
  const atlasMemoryRepository = new IndexedDBAtlasMemoryRepository(database);
  const notificationStateRepository = new IndexedDBNotificationStateRepository(database);
  const captureRepository = new IndexedDBCaptureRepository(database);
  const services: DataServices = { taskRepository, planningRepository, habitRepository, executionHistoryRepository,
    profileRepository, atlasMemoryRepository, notificationStateRepository, captureRepository };
  const ports = [taskRepository, planningRepository, habitRepository, executionHistoryRepository, profileRepository, atlasMemoryRepository, notificationStateRepository];
  const stopCommit = execution.subscribe(() => { if (execution.getStatus().phase === "saved") {
    taskRepository.scope.acknowledgeRevisionConflict(); planningRepository.scope.acknowledgeRevisionConflict(); executionHistoryRepository.scope.acknowledgeRevisionConflict();
  } });
  return {
    services, database, focus: new LocalFocusSession(database), taskRepository,
    initialize: async () => { await Promise.all(Object.values(services).map(port => port.initialize())); },
    /** Barrier for queued local writes only, never cloud sync or a multi-domain transaction. */
    settle: async () => { await taskRepository.waitForPersistence(); await Promise.all(ports.map(port => port.scope.flush())); },
    close: () => { stopCommit(); execution.dispose(); for (const port of ports) port.dispose(); captureRepository.dispose(); database.close(); },
  };
}
