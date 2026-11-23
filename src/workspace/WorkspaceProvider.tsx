import { useLayoutEffect, useMemo } from "react";
import type { ReactNode } from "react";
import type { DataServices } from "../data/DataServicesContext";
import { WorkspaceContext } from "./workspaceContext";
import { WorkspaceLifetime } from "./workspaceLifetime";
import { workspaceKey } from "./workspaceIdentity";
import type { WorkspaceIdentity } from "./workspaceIdentity";

const owners = new WeakMap<object, string>();
function bindRepositories(services: DataServices, key: string) {
  const repositories = Object.values(services);
  if (repositories.length !== 8 || repositories.some(repo => !repo || typeof repo !== "object")) {
    throw new Error("A complete canonical repository bundle is required");
  }
  for (const repository of [services, ...repositories]) {
    const owner = owners.get(repository);
    if (owner !== undefined && owner !== key) throw new Error("Repositories belong to another workspace");
  }
  for (const repository of [services, ...repositories]) owners.set(repository, key);
}

export function WorkspaceProvider({ identity, services, children }: {
  identity: WorkspaceIdentity; services: DataServices; children: ReactNode;
}) {
  const key = workspaceKey(identity);
  bindRepositories(services, key);
  const scope = useMemo(() => new WorkspaceLifetime(key, services), [key, services]);
  useLayoutEffect(() => {
    scope.activate();
    return scope.retire;
  }, [scope]);
  return <WorkspaceContext.Provider value={scope}>{children}</WorkspaceContext.Provider>;
}
