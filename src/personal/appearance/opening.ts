import type { OpeningChoice } from "./appearancePreferences";

export type OpeningSequence = "full" | "short" | "still";
export function chooseOpening(choice: OpeningChoice, first: boolean, reduced: boolean, replay = false): OpeningSequence | null {
  if (replay) return reduced ? "still" : "full";
  if (reduced || choice === "off") return null;
  return choice === "automatic" ? first ? "full" : "short" : choice;
}
export const openingDuration: Record<OpeningSequence, number> = { full: 4200, short: 1050, still: 1600 };
