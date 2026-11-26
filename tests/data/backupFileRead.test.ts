import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { readRestoreFile, RESTORE_FILE_TIMEOUT_MS } from "../../src/data/recovery/readRestoreFile.ts";

const file = new File(["archive"], "synthetic.lifeos");

function readerFixture(t: TestContext) {
  const instances: FakeReader[] = [];
  class FakeReader {
    static LOADING = 1;
    readyState = 0;
    result: ArrayBuffer | null = null;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    aborts = 0;
    constructor() { instances.push(this); }
    readAsArrayBuffer(selected: File) {
      assert.equal(selected, file);
      this.readyState = FakeReader.LOADING;
    }
    abort() { this.aborts++; this.readyState = 2; this.onabort?.(); }
    complete(text: string) {
      this.readyState = 2;
      this.result = new TextEncoder().encode(text).buffer;
      this.onload?.();
    }
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, "FileReader");
  Object.defineProperty(globalThis, "FileReader", { configurable: true, value: FakeReader });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "FileReader", previous);
    else Reflect.deleteProperty(globalThis, "FileReader");
  });
  return () => {
    const active = instances.at(-1);
    assert.ok(active);
    return active;
  };
}

test("backup file reader returns only the full selected byte snapshot", async t => {
  const reader = readerFixture(t);
  const pending = readRestoreFile(file, new AbortController().signal);
  reader().complete("archive");
  assert.equal(await pending, "archive");
  assert.equal(reader().onload, null);
});

test("backup file reader rejects short or failed reads", async t => {
  const reader = readerFixture(t);
  const short = readRestoreFile(file, new AbortController().signal);
  reader().complete("arch");
  await assert.rejects(short, /did not complete/);
  const failed = readRestoreFile(file, new AbortController().signal);
  reader().onerror?.();
  await assert.rejects(failed, /did not complete/);
});

test("cancelling a backup read stops I/O and ignores a late completion", async t => {
  const reader = readerFixture(t);
  const controller = new AbortController();
  const first = readRestoreFile(file, controller.signal);
  const retired = reader();
  controller.abort();
  retired.complete("archive");
  await assert.rejects(first, /did not complete/);
  assert.equal(retired.aborts, 1);
  const second = readRestoreFile(file, new AbortController().signal);
  reader().complete("archive");
  assert.equal(await second, "archive");
});

test("a stalled backup file read aborts at its deadline", async t => {
  const reader = readerFixture(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const result = readRestoreFile(file, new AbortController().signal);
  t.mock.timers.tick(RESTORE_FILE_TIMEOUT_MS);
  await assert.rejects(result, /did not complete/);
  assert.equal(reader().aborts, 1);
});
