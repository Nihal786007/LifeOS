import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "../src/theme/ThemeProvider";
import { PersonalRegistry } from "../src/personal/personalRegistry";
import { PersonalStartup } from "../src/personal/PersonalStartup";
import { PersonalWorkspaceView } from "./PersonalWorkspaceView";
import { enablePersonalInstallation } from "./pwa/personalInstallation";
import { PersonalAppearanceProvider } from "../src/personal/appearance/PersonalAppearanceProvider";
import "./personal.css";
import "./signature.css";

const registry = new PersonalRegistry();
enablePersonalInstallation();

createRoot(document.getElementById("root")!).render(<StrictMode>
  <ThemeProvider>
    <PersonalAppearanceProvider>
      <PersonalStartup registry={registry} workspaceView={PersonalWorkspaceView} />
    </PersonalAppearanceProvider>
  </ThemeProvider>
</StrictMode>);
