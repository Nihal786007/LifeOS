import { useState } from "react";
import Modal from "../components/ui/Modal";

const commands = [
  ["dashboard", "Open Dashboard", "today home priorities"],
  ["planning", "Open Planning", "goal month week"],
  ["tasks", "Open Tasks", "add task checklist"],
  ["habits", "Open Habits", "track habit"],
  ["focus", "Open Focus", "timer session"],
  ["atlas", "Open ATLAS brief", "intelligence recommendation"],
  ["statistics", "Open Analytics", "progress history"],
  ["reviews", "Open Reviews", "reflection week"],
  ["capture", "Open Quick Capture", "idea inbox note"],
  ["appearance", "Open Appearance Studio", "wallpaper theme accent"],
  ["settings", "Open Settings", "profile backup recovery updates"],
] as const;
export type PersonalCommand = typeof commands[number][0];

export function PersonalCommandPalette({ onClose, onCommand }: { onClose(): void; onCommand(command: PersonalCommand): void }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const matches = commands.filter(([, title, terms]) => (title + " " + terms).toLowerCase().includes(query.toLowerCase().trim()));
  const index = Math.min(selected, Math.max(0, matches.length - 1));
  return <Modal open title="Command palette" onClose={onClose} dismissOnBackdrop>
    <p className="text-sm text-lifeos-text-secondary"><kbd>Ctrl / ⌘ + K</kbd> opens this palette. Use <kbd>↑</kbd> and <kbd>↓</kbd> to choose, <kbd>Enter</kbd> to open, and <kbd>Esc</kbd> to close.</p>
    <form onSubmit={event => { event.preventDefault(); if (matches[index]) onCommand(matches[index][0]); }}>
      <label className="block text-sm font-semibold">Find a page or command
        <input className="lifeos-field mt-1 block w-full" value={query} aria-controls="personal-commands" onChange={event => { setQuery(event.target.value); setSelected(0); }}
          onKeyDown={event => {
            if (!matches.length || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
            event.preventDefault();
            setSelected((index + (event.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
          }} />
      </label>
      <p className="mt-2 text-xs text-lifeos-muted" role="status">
        {matches[index] ? `Enter to open: ${matches[index][1]}` : "No matching commands."}
      </p>
      <ul className="mt-3 max-h-64 space-y-1 overflow-y-auto" id="personal-commands">
        {matches.map(([id, title], row) => <li key={id}>
          <button type="button" data-highlighted={row === index} className="aurora-command-row w-full rounded-lg px-3 py-2.5 text-left text-sm font-semibold"
            onClick={() => onCommand(id)}>{title}</button>
        </li>)}
      </ul>
    </form>
  </Modal>;
}
