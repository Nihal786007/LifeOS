import type { PersonalWorkspaceViewProps } from "../src/personal/PersonalStartup";
import { PersonalApplication } from "../src/personal/PersonalApplication";
import { CanonicalProviders } from "../src/providers/CanonicalProviders";
import { PersonalBackup } from "../src/personal/PersonalBackup";
import { PersonalRestore } from "../src/personal/PersonalRestore";
import { PersonalInstallationPanel } from "./pwa/PersonalInstallationPanel";

export function PersonalWorkspaceView({ registry, workspace, selected, controls }: PersonalWorkspaceViewProps) {
  return <CanonicalProviders identity={workspace.database.identity} services={workspace.services}>
    <PersonalApplication workspace={workspace} recovery={<>
      <div id="personal-recovery">
        <PersonalBackup workspace={workspace}>
          <PersonalRestore registry={registry} selection={selected.selection} controls={controls} />
        </PersonalBackup>
      </div>
      <div id="personal-installation"><PersonalInstallationPanel /></div>
    </>} />
  </CanonicalProviders>;
}
