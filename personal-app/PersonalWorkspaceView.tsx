import type { PersonalWorkspaceViewProps } from "../src/personal/PersonalStartup";
import { PersonalApplication } from "../src/personal/PersonalApplication";
import { CanonicalProviders } from "../src/providers/CanonicalProviders";
import { PersonalBackup } from "../src/personal/PersonalBackup";
import { PersonalRestore } from "../src/personal/PersonalRestore";

export function PersonalWorkspaceView({ registry, workspace, selected, controls }: PersonalWorkspaceViewProps) {
  return <CanonicalProviders identity={workspace.database.identity} services={workspace.services}>
    <PersonalApplication workspace={workspace} recovery={<PersonalBackup workspace={workspace}>
      <PersonalRestore registry={registry} selection={selected.selection} controls={controls} />
    </PersonalBackup>} />
  </CanonicalProviders>;
}
