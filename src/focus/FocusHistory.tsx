import { useAuth } from "../auth/AuthContext";
import { useAccountData } from "../data/account/AccountDataContext";
import type { FocusEvidenceSource } from "./focusEvidence";
import FocusHistoryView from "./FocusHistoryView";

function AccountFocusHistory({ state }: { state: FocusEvidenceSource }) {
  const { syncStatus } = useAccountData();
  const notice = syncStatus?.connected && !syncStatus.hasError ? undefined : syncStatus?.hasError
    ? "Sync needs attention. Showing the history available on this device."
    : "Showing recorded history on this device. Changes from other devices may not be up to date.";
  return <FocusHistoryView state={state} notice={notice} />;
}

export default function FocusHistory({ state }: { state: FocusEvidenceSource }) {
  const { identity } = useAuth();
  return identity ? <AccountFocusHistory key={identity.userId} state={state} /> : null;
}
