import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "../src/theme/ThemeProvider";
import { PersonalRegistry } from "../src/personal/personalRegistry";
import { PersonalStartup } from "../src/personal/PersonalStartup";
import { PersonalApplication } from "../src/personal/PersonalApplication";
import { CanonicalProviders } from "../src/providers/CanonicalProviders";
import "./personal.css";

const registry = new PersonalRegistry();

createRoot(document.getElementById("root")!).render(<StrictMode>
  <ThemeProvider>
    <PersonalStartup registry={registry} renderWorkspace={workspace =>
      <CanonicalProviders identity={workspace.database.identity} services={workspace.services}>
        <PersonalApplication workspace={workspace} />
      </CanonicalProviders>} />
  </ThemeProvider>
</StrictMode>);
