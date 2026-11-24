import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "../src/theme/ThemeProvider";
import { PersonalRegistry } from "../src/personal/personalRegistry";
import { PersonalStartup } from "../src/personal/PersonalStartup";
import "./personal.css";

const registry = new PersonalRegistry();

createRoot(document.getElementById("root")!).render(<StrictMode>
  <ThemeProvider>
    <PersonalStartup registry={registry} renderWorkspace={() =>
      <main className="bg-lifeos-app min-h-dvh px-4 py-12 text-lifeos-text">
        <section className="lifeos-surface-panel mx-auto max-w-xl p-6 sm:p-8">
          <h1 className="text-3xl font-bold">LifeOS Personal</h1>
          <p role="status" className="mt-3">Your local workspace is ready.</p>
        </section>
      </main>} />
  </ThemeProvider>
</StrictMode>);
