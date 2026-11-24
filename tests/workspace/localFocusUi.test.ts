import { createElement } from "react";
import type { ComponentType } from "react";
import test from "node:test";
import assert from "node:assert/strict";
import { executionFixture } from "../data/localExecutionFixtures.ts";
import { localA, localB } from "../data/localIndexedDBFixtures.ts";
import { mountWorkspace } from "./workspaceHarness.ts";
import type { LocalFocusApplication } from "../../src/focus/LocalFocusApplication";
import type { LocalTransaction } from "../../src/data/local/localWorkspaceDatabase";

async function harness() {
  const h = await mountWorkspace();
  const w = h.document.defaultView!;
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  w.HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  const Screen = h.load("src/focus/LocalFocusApplication.tsx").LocalFocusApplication as ComponentType<Parameters<typeof LocalFocusApplication>[0]>;
  const Orchestrator = h.load("src/atlas/orchestration/AtlasAIOrchestrator.ts").AtlasAIOrchestrator as typeof import("../../src/atlas/orchestration/AtlasAIOrchestrator").AtlasAIOrchestrator;
  const synth = { generate() { throw Error("Unexpected provider access"); } };
  const orchestrator = new Orchestrator(synth as never);
  const node = (focus: Parameters<typeof LocalFocusApplication>[0]["focus"]) =>
    createElement(Screen, { focus, orchestrator, onExit() {}, onContinue() {} });
  const until = async (predicate: () => boolean) => {
    for (let i = 0; i < 100; i++) {
      if (predicate()) return;
      await h.flush(() => new Promise<void>(resolve => setImmediate(resolve)));
    }
    assert.ok(predicate(), h.text());
  };
  const button = (label: string, root: ParentNode = h.document) =>
    [...root.querySelectorAll("button")].find(element => element.textContent?.trim() === label);
  const click = async (label: string, root?: ParentNode) => {
    await until(() => !!button(label, root));
    await h.flush(() => button(label, root)!.click());
  };
  const start = async () => {
    await until(() => !!h.document.querySelector("#focus-task"));
    await h.flush(() => {
      const select = h.document.querySelector<HTMLSelectElement>("#focus-task")!;
      select.value = "4";
      select.dispatchEvent(new w.Event("change", { bubbles: true }));
    });
    await click("Start Focus");
    await until(() => !!button("Pause"));
  };
  const duration = async (value: string) => {
    await h.flush(() => {
      const input = h.document.querySelector<HTMLInputElement>("#local-focus-duration")!;
      Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new w.Event("input", { bubbles: true }));
    });
  };
  return { ...h, node, until, button, click, start, duration };
}

test("real local Focus controls persist pause, reopen and cancel without History", async t => {
  const f = executionFixture(t), a = f.make(), b = f.make(), h = await harness();
  try {
    await f.seed(a);
    await h.render(localA, a.services, h.node(a.focus));
    await h.start();
    await h.click("Pause");
    await h.until(() => !!h.button("Resume"));
    await h.render(localA, a.services);
    a.close();
    await h.render(localA, b.services, h.node(b.focus));
    await h.until(() => !!h.button("Resume"));
    await h.click("End Session");
    assert.match(h.document.querySelector("dialog")!.textContent!, /could not be measured/);
    await h.click("Continue focusing");
    await h.click("Resume");
    await h.until(() => !!h.button("Pause"));
    await h.click("Cancel session");
    await h.until(() => h.text().includes("Session cancelled."));
    assert.equal(await h.flush(() => b.focus.read(f.authority())), null);
    assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []);
    assert.equal(h.networkCalls(), 0);
    assert.deepEqual(h.errors, []);
  } finally { await h.close(); }
});

test("real duration review rejects invalid input and recovers lost acknowledgement once", async t => {
  const f = executionFixture(t), a = f.make(), h = await harness();
  try {
    await f.seed(a);
    const nativeStart = a.focus.start.bind(a.focus);
    t.mock.method(a.focus, "start", (...[id, sessionId, , scope]: Parameters<typeof nativeStart>) =>
      nativeStart(id, sessionId, new Date(Date.now() - 120_000).toISOString(), scope));
    await h.render(localA, a.services, h.node(a.focus));
    await h.start();
    await h.click("End Session");
    await h.duration("-3");
    assert.equal(h.button("Save confirmed duration")?.disabled, true);
    await h.duration("60");
    assert.equal(h.button("Save confirmed duration")?.disabled, false);
    const native = a.database.transaction.bind(a.database);
    let once = true;
    t.mock.method(a.database, "transaction", async <T>(mode: "readonly" | "readwrite", run: (tx: LocalTransaction<T>) => void) => {
      const result = await native(mode, run);
      if (mode === "readwrite" && once) { once = false; throw Error("Synthetic lost acknowledgement"); }
      return result;
    });
    await h.flush(() => {
      const save = h.button("Save confirmed duration")!;
      save.click();
      save.click();
    });
    await h.until(() => h.text().includes("Saved Focus session recovered."));
    const history = await a.services.executionHistoryRepository.readCurrent();
    assert.equal(history.length, 1);
    assert.equal(history[0].metadata?.durationMs, 60_000);
    assert.equal(history[0].xpAwarded, 0);
    assert.equal(h.value().tasks[0].completed, false);
    assert.equal(h.networkCalls(), 0);
    assert.deepEqual(h.errors, []);
  } finally { await h.close(); }
});

test("local Focus controls from a retired workspace cannot mutate the new workspace", async t => {
  const f = executionFixture(t), a = f.make(), b = f.make(localB), h = await harness();
  try {
    await f.seed(a);
    await f.seed(b);
    await h.render(localA, a.services, h.node(a.focus));
    await h.start();
    const stale = h.button("Cancel session")!;
    await h.render(localB, b.services, h.node(b.focus));
    await h.until(() => !!h.button("Start Focus"));
    await h.flush(() => stale.click());
    assert.ok(await a.focus.read(f.authority()));
    assert.equal(await b.focus.read(f.authority(localB)), null);
    assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []);
    assert.equal(h.networkCalls(), 0);
  } finally { await h.close(); }
});
