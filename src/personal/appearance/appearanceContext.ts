import { createContext, useContext } from "react";
import type { PersonalAppearance } from "./appearancePreferences";

export interface AppearanceControls {
  draft: PersonalAppearance;
  setDraft(value: PersonalAppearance): void;
  dirty: boolean;
  locked: boolean;
  busy: boolean;
  message: string;
  failed: boolean;
  openingRequest: number;
  replayOpening(): void;
  discard(): void;
  reload(): void;
  save(): void;
}

export const AppearanceContext = createContext<AppearanceControls | null>(null);
export const usePersonalAppearance = () => useContext(AppearanceContext);
