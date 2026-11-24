import test from "node:test";
import assert from "node:assert/strict";
import { IDBObjectStore } from "fake-indexeddb";
import { executionFixture, command } from "./localExecutionFixtures.ts";
import { localB } from "./localIndexedDBFixtures.ts";
import type { LocalTransaction } from "../../src/data/local/localWorkspaceDatabase";
import type { ParentExecutionCommand } from "../../src/data/tasks/taskExecutionBoundary";

type Bundle = ReturnType<ReturnType<typeof executionFixture>["make"]>;
async function parent(bundle: Bundle, scope: ParentExecutionCommand["parent"], action: ParentExecutionCommand["action"], n: number) {
  const { taskRepository: tasks, planningRepository: planning } = bundle.services;
  return { operationId: command(n).operationId, parent: scope, action, id: { goal: 1, month: 2, week: 3 }[scope],
    tasks: tasks.revision!.authorityOf(await tasks.readCurrent())!,
    planning: planning.revision!.authorityOf(await planning.initialize())! };
}

for (const level of ["goal", "month", "week"] as const) {
  test(`explicit local ${level} completion and reversal persist canonical children and award at most once`, async t => {
    const f = executionFixture(t), a = f.make(), scope = f.authority();
    await f.seed(a, true);
    const complete = await parent(a, level, "complete", 40);
    const execution = a.services.taskRepository.execution!;
    const saved = await execution.executeParent!(complete, scope);
    assert.equal(saved.status, "saved");
    assert.equal((await execution.executeParent!(complete, scope)).status, "recovered");
    const after = await a.services.taskRepository.readCurrent();
    assert.equal(after.find(row => row.id === 4)?.completed, true);
    assert.equal(after.find(row => row.id === 5)?.completed, false);
    const history = await a.services.executionHistoryRepository.readCurrent();
    const xp = history.reduce((sum, row) => sum + row.xpAwarded, 0);
    assert.ok(xp > 0);
    const reopen = await parent(a, level, "reopen", 41);
    assert.equal((await execution.executeParent!(reopen, scope)).status, "saved");
    const again = await parent(a, level, "complete", 42);
    assert.equal((await execution.executeParent!(again, scope)).status, "saved");
    a.close();
    const b = f.make();
    assert.equal((await b.services.taskRepository.readCurrent())[0].completed, true);
    assert.equal((await b.services.executionHistoryRepository.readCurrent()).reduce((sum, row) => sum + row.xpAwarded, 0), xp);
  });

  test(`explicit local ${level} deletion preserves standalone Task and canonical cascade`, async t => {
    const f = executionFixture(t), a = f.make(), scope = f.authority();
    await f.seed(a, true);
    const input = await parent(a, level, "delete", 50);
    const result = await a.services.taskRepository.execution!.executeParent!(input, scope);
    assert.equal(result.status, "saved");
    const plan = await a.services.planningRepository.initialize();
    assert.equal(plan.lifeGoals.length, level === "goal" ? 0 : 1);
    assert.equal(plan.monthlyOutcomes.length, level === "week" ? 1 : 0);
    assert.equal(plan.weeklyFocuses.length, 0);
    assert.deepEqual((await a.services.taskRepository.readCurrent()).map(row => row.id), [5]);
    assert.deepEqual((await a.services.executionHistoryRepository.readCurrent()).map(row => row.xpAwarded), [0]);
  });
}

test("Task completion wins before stale parent execution and preserves the existing ledger", async t => {
  const f = executionFixture(t), a = f.make(), b = f.make(), scope = f.authority();
  await f.seed(a, true);
  const stale = await parent(a, "goal", "delete", 51);
  assert.equal((await b.services.taskRepository.execution!.execute(command(), scope)).status, "saved");
  assert.deepEqual(await a.services.taskRepository.execution!.executeParent!(stale, scope),
    { status: "failed", operationId: stale.operationId, reason: "revision-conflict" });
  assert.equal((await a.services.planningRepository.initialize()).lifeGoals[0].completed, true);
  assert.equal((await a.services.executionHistoryRepository.readCurrent()).length, 4);
});

test("parent request success followed by native abort rolls back data, XP and the receipt", async t => {
  const f = executionFixture(t), a = f.make(), scope = f.authority();
  await f.seed(a, true);
  const input = await parent(a, "goal", "complete", 52);
  const add = IDBObjectStore.prototype.add;
  t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof add>) {
    const request = add.apply(this, args);
    if (args[0]?.collection === "execution-history") request.addEventListener("success", () => this.transaction.abort());
    return request;
  });
  assert.deepEqual(await a.services.taskRepository.execution!.executeParent!(input, scope),
    { status: "failed", operationId: input.operationId, reason: "aborted" });
  const b = f.make();
  assert.equal((await b.services.taskRepository.execution!.reconcileParent!(input, scope)).status, "not-recorded");
  assert.equal((await b.services.taskRepository.readCurrent())[0].completed, false);
  assert.equal((await b.services.planningRepository.initialize()).lifeGoals[0].completed, false);
  assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []);
});

test("lost parent acknowledgement resolves from the exact receipt and refuses foreign ownership", async t => {
  const f = executionFixture(t), a = f.make(), b = f.make(localB), scope = f.authority();
  await f.seed(a, true);
  const input = await parent(a, "goal", "complete", 53);
  const transaction = a.database.transaction.bind(a.database);
  t.mock.method(a.database, "transaction", async <T>(mode: "readonly" | "readwrite", run: (tx: LocalTransaction<T>) => void) => {
    const result = await transaction(mode, run);
    if (mode === "readwrite") throw Error("Synthetic lost acknowledgement");
    return result;
  });
  assert.equal((await a.services.taskRepository.execution!.executeParent!(input, scope)).status, "unknown");
  a.close();
  const reopened = f.make();
  const recovered = await reopened.services.taskRepository.execution!.reconcileParent!(input, scope);
  assert.ok(recovered.status === "recovered");
  assert.equal((await b.services.taskRepository.execution!.executeParent!(input, f.authority(localB))).status, "failed");
  assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []);
  const history = await reopened.services.executionHistoryRepository.readCurrent();
  assert.equal(history.length, recovered.receipt.eventCount);
  assert.equal(history.filter(row => row.type === "life_goal_completed").length, 1);
  assert.equal(history.reduce((sum, row) => sum + row.xpAwarded, 0), recovered.receipt.xpDelta);
});
