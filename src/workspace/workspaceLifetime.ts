import type { DataServices } from "../data/DataServicesContext";
import type { WorkspaceScope } from "./workspaceContext";
import { cloudWorkspaceIdentity, localWorkspaceIdentity } from "./workspaceIdentity";

/** Commit-owned lifetime; a later mount always receives a different instance. */
export class WorkspaceLifetime implements WorkspaceScope {
  readonly identity;
  readonly key: string;
  readonly services: DataServices;
  private active = false;
  constructor(key: string, services: DataServices) {
    this.key = key;
    this.services = services;
    this.identity = key.startsWith("local:")
      ? localWorkspaceIdentity(key.slice(6)) : cloudWorkspaceIdentity(key.slice(6));
  }
  isCurrent = () => this.active;
  assertCurrent = () => {
    if (!this.active) throw new Error("Workspace lifetime is no longer current");
  };
  activate = () => { this.active = true; };
  retire = () => { this.active = false; };
}
