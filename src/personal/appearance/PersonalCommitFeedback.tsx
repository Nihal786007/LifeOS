import { useEffect, useState } from "react";
import type { AsyncExecutionHistoryRepository } from "../../data/execution/asyncExecutionHistoryRepository";
import type { ExecutionRecord } from "../../shared/execution";

export function PersonalCommitFeedback({ history }: { history?: AsyncExecutionHistoryRepository }) {
  const [completion, showCompletion] = useState<"task" | "habit">();
  useEffect(() => {
    if (!history) return;
    let previous: Set<string> | undefined;
    let active: { domain: "task" | "habit"; entityId: number } | undefined;
    let timer: number | undefined;
    const key = (record: ExecutionRecord) => JSON.stringify([record.type, record.id, record.entityId, record.createdAt]);
    const unsubscribe = history.subscribe(event => {
      if (event.type !== "history") return;
      const activities = event.records.filter(record =>
        record.type === "task_completed" || record.type === "task_uncompleted" ||
        record.type === "habit_completed" || record.type === "habit_uncompleted");
      const seen = previous;
      previous = new Set(activities.map(key));
      const newest = seen && activities.find(record => !seen.has(key(record)));
      if (!newest) return;
      const domain = newest.type.startsWith("task_") ? "task" : "habit";
      if (newest.type === "task_uncompleted" || newest.type === "habit_uncompleted") {
        if (active?.domain === domain && active.entityId === newest.entityId) {
          window.clearTimeout(timer);
          active = undefined;
          showCompletion(undefined);
        }
        return;
      }
      window.clearTimeout(timer);
      active = { domain, entityId: newest.entityId };
      showCompletion(domain);
      timer = window.setTimeout(() => { active = undefined; showCompletion(undefined); }, 2400);
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, [history]);
  return <>
    {/* Canonical Task execution already has a status announcement. */}
    {completion === "task" && <span className="signature-commit" aria-hidden="true">Task completion saved</span>}
    <div role="status" aria-atomic="true">
      {completion === "habit" && <span className="signature-commit">Habit completion saved</span>}
    </div>
  </>;
}
