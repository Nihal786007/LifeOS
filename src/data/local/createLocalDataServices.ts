import type { DataServices } from "../DataServicesContext";
import type { WorkspaceIdentity } from "../../workspace/workspaceIdentity";
import { LocalWorkspaceDatabase } from "./localWorkspaceDatabase.ts";
import type { LocalDatabaseOptions } from "./localWorkspaceDatabase";
import { IndexedDBCaptureRepository } from "./indexedDBCaptureRepository.ts";
import { LocalTaskExecution } from "./localTaskExecution.ts";
import { IndexedDBTaskRepository, IndexedDBPlanningRepository, IndexedDBHabitRepository, IndexedDBExecutionHistoryRepository,
  IndexedDBProfileRepository, IndexedDBAtlasMemoryRepository, IndexedDBNotificationStateRepository } from "./indexedDBCanonicalRepositories.ts";

/** Explicit injection only. Never called by authenticated startup or a public local route. */
export function createLocalDataServices(identity: WorkspaceIdentity, options: LocalDatabaseOptions = {}) {
  const database = new LocalWorkspaceDatabase(identity, options);
  const execution = new LocalTaskExecution(database, async () => {
    await Promise.all([taskRepository.scope.flush(), planningRepository.scope.flush(), executionHistoryRepository.scope.flush()]);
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
  return {
    services, database,
    initialize: async () => { await Promise.all(Object.values(services).map(port => port.initialize())); },
    /** Barrier for queued local writes only, never cloud sync or a multi-domain transaction. */
    settle: async () => { await taskRepository.waitForPersistence(); await Promise.all(ports.map(port => port.scope.flush())); },
    close: () => { execution.dispose(); for (const port of ports) port.dispose(); captureRepository.dispose(); database.close(); },
  };
}
