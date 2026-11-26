import type { PersonalWorkspaceViewProps } from "../src/personal/PersonalStartup";
import { PersonalApplication } from "../src/personal/PersonalApplication";
import { CanonicalProviders } from "../src/providers/CanonicalProviders";
import { PersonalBackup } from "../src/personal/PersonalBackup";
import { PersonalRestore } from "../src/personal/PersonalRestore";
import { PersonalInstallationPanel } from "./pwa/PersonalInstallationPanel";
import { PersonalCommitFeedback } from "../src/personal/appearance/PersonalCommitFeedback";
import { workspaceKey } from "../src/workspace/workspaceIdentity";

export function PersonalWorkspaceView({ registry, workspace, selected, controls, switching }: PersonalWorkspaceViewProps) {
  return <CanonicalProviders identity={workspace.database.identity} services={workspace.services}>
    <PersonalCommitFeedback key={workspaceKey(workspace.database.identity)} history={workspace.services.executionHistoryRepository} />
    <PersonalApplication workspace={workspace} suspendVoice={switching} recovery={<>
      <div id="personal-recovery">
        <PersonalBackup workspace={workspace}>
          <PersonalRestore key={selected.selection.revision} registry={registry} selection={selected.selection} controls={controls} />
        </PersonalBackup>
      </div>
      <div id="personal-installation"><PersonalInstallationPanel /></div>
    </>} />
  </CanonicalProviders>;
}
