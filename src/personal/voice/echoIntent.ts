export type EchoPage = "dashboard" | "planning" | "tasks" | "habits" | "focus" | "atlas" | "reviews";
export type EchoIntent =
  | { kind: "morning" | "evening" | "habits" | "rolling" | "details" | "stop" | "help" }
  | { kind: "navigate"; page: EchoPage }
  | { kind: "capacity"; minutes: number };

const destinations = new Map<string, EchoPage>([
  ["open dashboard", "dashboard"], ["show today", "dashboard"], ["show my tasks", "tasks"], ["open tasks", "tasks"],
  ["open planning", "planning"], ["show my goals", "planning"], ["open habits", "habits"], ["open focus", "focus"],
  ["open atlas", "atlas"], ["open reviews", "reviews"],
]);
const questions = new Map<string, "morning" | "evening" | "habits" | "rolling" | "details" | "stop">([
  ["what should i do today", "morning"], ["read my morning briefing", "morning"], ["morning briefing", "morning"],
  ["evening review", "evening"], ["read my evening review", "evening"],
  ["how many habits are remaining", "habits"], ["review my seven-day plan", "rolling"], ["review my seven day plan", "rolling"],
  ["review my 7 day plan", "rolling"], ["stop speaking", "stop"],
  ["read my plan details", "details"], ["explain today's plan", "details"],
]);
const numbers = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

export function interpretEcho(input: string): EchoIntent {
  if (input.length > 180) return { kind: "help" };
  const text = input.trim().replace(/[?.!]$/, "").toLowerCase().replace(/\s+/g, " ");
  const destination = destinations.get(text);
  if (destination) return { kind: "navigate", page: destination };
  const intent = questions.get(text);
  if (intent) return { kind: intent };
  const time = /^i have (\d{1,4}|[a-z]{3,6}) (hour|hours|minute|minutes) available today$/.exec(text);
  if (time) {
    const number = /^\d+$/.test(time[1]) ? Number(time[1]) : numbers.indexOf(time[1]);
    const minutes = number * (time[2].startsWith("hour") ? 60 : 1);
    if (minutes >= 0 && minutes <= 1440) return { kind: "capacity", minutes };
  }
  return { kind: "help" };
}
