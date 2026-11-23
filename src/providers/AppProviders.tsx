import type { ReactNode } from "react";
import { AuthProvider } from "../auth/AuthContext";
import AuthDataBoundary from "../components/auth/AuthDataBoundary";
import { AccountDataProvider, useAccountData } from "../data/account/AccountDataContext";
import { GoogleCalendarProvider } from "../connectors/googleCalendar/GoogleCalendarContext";
import { cloudWorkspaceIdentity } from "../workspace/workspaceIdentity";
import { CanonicalProviders } from "./CanonicalProviders";

interface AppProvidersProps { children: ReactNode }

export function AppProviders({ children }: AppProvidersProps) {
  return <AuthProvider><AccountDataProvider><AuthDataBoundary>
    <AuthenticatedCanonicalProviders>{children}</AuthenticatedCanonicalProviders>
  </AuthDataBoundary></AccountDataProvider></AuthProvider>;
}

function AuthenticatedCanonicalProviders({ children }: AppProvidersProps) {
  const { services, ownerUserId } = useAccountData();
  if (!services || !ownerUserId) throw new Error("Authenticated data services are unavailable");
  return <CanonicalProviders identity={cloudWorkspaceIdentity(ownerUserId)} services={services}>
    <GoogleCalendarProvider>{children}</GoogleCalendarProvider>
  </CanonicalProviders>;
}
