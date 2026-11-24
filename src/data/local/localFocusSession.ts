import { buildConfirmedFocusCompletionRecord, isFocusCompletionRecord } from "../../focus/focusAudit.ts";
import { createFocusSession, isFocusActiveSession } from "../../focus/focusSession.ts";
import type { FocusActiveSession } from "../../focus/focusSession";
import type { TaskExecutionAuthority } from "../tasks/taskExecutionBoundary";
import type { ExecutionRecord } from "../../shared/execution";
import type { Task } from "../../shared/types";
import { workspaceKey } from "../../workspace/workspaceIdentity.ts";
import { check, collection, copy, executionValid, taskValid, validId } from "./localRecordValidation.ts";
import { LocalOrderedCollection } from "./localRepositorySupport.ts";
import { LocalRevisions } from "./localRevisions.ts";
import { LocalStorageError } from "./localStorageError.ts";
import type { LocalWorkspaceDatabase } from "./localWorkspaceDatabase";

const SESSIONS = "focus-active-sessions";
const RECEIPTS = "focus-finalization-receipts";
const ACTIVE = "active";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const instant = (value: string) => typeof value === "string" && Number.isFinite(Date.parse(value));

export interface LocalFocusSnapshot {
  version: 1;
  owner: string;
  revision: number;
  session: FocusActiveSession;
}

type Finalization = { kind: "cancel" } | { kind: "complete"; confirmedMs: number };
type Transition = { kind: "pause" | "resume" } | Finalization;

export interface LocalFocusReceipt {
  version: 1;
  owner: string;
  sessionId: string;
  revision: number;
  decision: Finalization;
  event: ExecutionRecord | null;
}

export type LocalFocusFinalization =
  | { status: "saved" | "recovered"; receipt: LocalFocusReceipt }
  | { status: "unknown"; sessionId: string };

export class LocalFocusSession {
  private readonly db: LocalWorkspaceDatabase;
  private readonly tasks: LocalOrderedCollection<Task>;
  private readonly history: LocalOrderedCollection<ExecutionRecord>;
  private readonly revisions: LocalRevisions<ExecutionRecord[]>;

  constructor(db: LocalWorkspaceDatabase) {
    this.db = db;
    this.tasks = new LocalOrderedCollection(db, "tasks", rows => collection(rows, taskValid, row => row.id), row => String(row.id));
    this.history = new LocalOrderedCollection(db, "execution-history", rows => collection(rows, executionValid, row => row.id, true));
    this.revisions = new LocalRevisions(db, "history");
  }

  get owner() { return workspaceKey(this.db.identity); }

  private authorize(authority: TaskExecutionAuthority) {
    if (authority.key !== this.owner) throw new LocalStorageError("authority-mismatch");
    authority.assertCurrent();
  }

  private snapshot(value: unknown): LocalFocusSnapshot {
    const row = value as LocalFocusSnapshot;
    check(row?.version === 1 && row.owner === this.owner && validId(row.revision) &&
      isFocusActiveSession(row.session) && uuid.test(row.session.sessionId) &&
      row.session.accountScope === this.workspaceId);
    return row;
  }

  private get workspaceId() {
    const identity = this.db.identity;
    check(identity.kind === "local");
    return identity.workspaceId;
  }

  private receipt(value: unknown, sessionId: string): LocalFocusReceipt {
    const row = value as LocalFocusReceipt;
    check(row?.version === 1 && row.owner === this.owner && row.sessionId === sessionId && validId(row.revision));
    check(row.decision?.kind === "cancel" ? row.event === null :
      row.decision?.kind === "complete" && executionValid(row.event) && isFocusCompletionRecord(row.event) &&
      row.event.metadata?.focusSessionId === sessionId && row.event.metadata.durationMs === row.decision.confirmedMs &&
      row.event.metadata.durationEvidence === "user_confirmed" && validId(row.decision.confirmedMs) && row.decision.confirmedMs > 0);
    return row;
  }

  async read(authority: TaskExecutionAuthority) {
    this.authorize(authority);
    const result = await this.db.transaction<LocalFocusSnapshot | null>("readonly", tx => tx.get(SESSIONS, ACTIVE, value => {
      this.authorize(authority);
      tx.result(value === undefined ? null : this.snapshot(value));
    }));
    this.authorize(authority);
    return result;
  }

  start(taskId: number, sessionId: string, at: string, authority: TaskExecutionAuthority) {
    this.authorize(authority);
    check(uuid.test(sessionId) && instant(at) && validId(taskId));
    const session = createFocusSession(taskId, this.workspaceId, at, sessionId);
    return this.db.transaction<LocalFocusSnapshot>("readwrite", tx => tx.get(SESSIONS, ACTIVE, current => {
      if (current !== undefined) throw new LocalStorageError("revision-conflict");
      tx.get(RECEIPTS, sessionId, receipt => {
        check(receipt === undefined);
        this.tasks.valuesIn(tx, tasks => {
          this.authorize(authority);
          check(tasks.some(task => task.id === taskId && !task.completed));
          const next: LocalFocusSnapshot = { version: 1, owner: this.owner, revision: 0, session };
          tx.add(SESSIONS, ACTIVE, next);
          tx.result(next);
        });
      });
    }));
  }

  async reconcile(sessionId: string, authority: TaskExecutionAuthority) {
    this.authorize(authority);
    check(uuid.test(sessionId));
    const result = await this.db.transaction<LocalFocusReceipt | null>("readonly", tx =>
      tx.get(RECEIPTS, sessionId, value => {
        this.authorize(authority);
        tx.result(value === undefined ? null : this.receipt(value, sessionId));
      }));
    this.authorize(authority);
    return result;
  }

  /** Discover terminal sessions after a reload that also lost the in-memory UUID. */
  async readFinalizations(authority: TaskExecutionAuthority) {
    this.authorize(authority);
    const result = await this.db.transaction<LocalFocusReceipt[]>("readonly", tx =>
      tx.list(RECEIPTS, rows => {
        this.authorize(authority);
        tx.result(rows.map(row => {
          check(uuid.test(row.id));
          return this.receipt(row.value, row.id);
        }));
      }));
    this.authorize(authority);
    return result;
  }

  async transition(expected: LocalFocusSnapshot, action: Transition, at: string,
    authority: TaskExecutionAuthority): Promise<LocalFocusSnapshot | LocalFocusFinalization> {
    this.authorize(authority);
    const { session: { sessionId }, revision } = this.snapshot(copy(expected));
    const decision = copy(action);
    check(instant(at));
    const finishing = decision.kind === "cancel" || decision.kind === "complete";
    let dispatched = false;
    try {
      return await this.db.transaction<LocalFocusSnapshot | LocalFocusFinalization>("readwrite", tx => {
        dispatched = true;
        this.authorize(authority);
        tx.get(RECEIPTS, sessionId, previous => {
          this.authorize(authority);
          if (previous !== undefined) {
            const receipt = this.receipt(previous, sessionId);
            if (!finishing || receipt.revision !== revision || receipt.decision.kind !== decision.kind ||
                (receipt.decision.kind === "complete" && decision.kind === "complete" &&
                  receipt.decision.confirmedMs !== decision.confirmedMs)) throw new LocalStorageError("revision-conflict");
            tx.result({ status: "recovered", receipt });
            return;
          }
          tx.get(SESSIONS, ACTIVE, value => {
            this.authorize(authority);
            if (value === undefined) throw new LocalStorageError("revision-conflict");
            const current = this.snapshot(value);
            if (current.session.sessionId !== sessionId || current.revision !== revision) {
              throw new LocalStorageError("revision-conflict");
            }
            const session = current.session;
            const finish = (decision: Finalization, event: ExecutionRecord | null) => {
              this.authorize(authority);
              const receipt: LocalFocusReceipt = { version: 1, owner: this.owner, sessionId, revision, decision, event };
              tx.add(RECEIPTS, sessionId, receipt);
              tx.remove(SESSIONS, ACTIVE);
              tx.result({ status: "saved", receipt });
            };
            if (decision.kind === "cancel") {
              finish(decision, null);
            } else if (decision.kind === "complete") {
              this.tasks.valuesIn(tx, tasks => {
                check(tasks.some(task => task.id === session.taskId && !task.completed));
                this.history.valuesIn(tx, records => {
                  check(!records.some(row => isFocusCompletionRecord(row) && row.metadata?.focusSessionId === sessionId));
                  const id = records.reduce((next, row) => Math.max(next, row.id + 1), Math.max(0, Date.parse(at)));
                  check(validId(id));
                  check(validId(decision.confirmedMs) && decision.confirmedMs > 0 &&
                    decision.confirmedMs <= Date.parse(at) - Date.parse(session.startedAt));
                  const event = buildConfirmedFocusCompletionRecord(session, at, id, decision.confirmedMs);
                  this.revisions.writeIn(tx, undefined, () => {
                    finish(decision, event);
                    this.history.replaceIn(tx, [event, ...records]);
                  }, true);
                });
              });
            } else {
              check((decision.kind === "pause" && session.status === "running") ||
                (decision.kind === "resume" && session.status === "paused"));
              check(Number.isSafeInteger(revision + 1));
              // Pause timestamps describe state, never calculate credited duration.
              const nextSession: FocusActiveSession = { ...session, status: "running" };
              delete nextSession.pausedAt;
              if (decision.kind === "pause") {
                nextSession.status = "paused";
                nextSession.pausedAt = at;
              }
              check(isFocusActiveSession(nextSession));
              const next = { ...current, session: nextSession, revision: revision + 1 };
              tx.put(SESSIONS, ACTIVE, next);
              tx.result(next);
            }
          });
        });
      });
    } catch (error) {
      if (finishing && dispatched && !(error instanceof LocalStorageError)) return { status: "unknown", sessionId };
      throw error;
    }
  }
}
