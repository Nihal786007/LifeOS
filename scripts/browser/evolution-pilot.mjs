import assert from "node:assert/strict";

export async function runEvolutionPilot({ click, see, evaluate, fill, poll, inventory, selector, screenshot, viewport, changeNetwork }) {
  const workspace = (await selector()).active;
  const before = await inventory(workspace);
  const settings = async () => (await inventory(workspace)).find(row => row.collection === "atlas-planning-inputs").value.inputs;
  const details = async label => {
    await poll(async () => assert.equal(await evaluate(`(() => {
      const summary = [...document.querySelectorAll("summary")].find(entry => entry.textContent.trim() === ${JSON.stringify(label)});
      if (!summary) return false;
      if (!summary.parentElement.open) summary.click();
      return true;
    })()`), true, label));
  };
  async function input(label, tag, value) {
    await poll(async () => assert.ok(await evaluate(`(() => {
      document.getElementById("evolution-pilot-input")?.removeAttribute("id");
      const field = [...document.querySelectorAll("label")].find(entry => [...entry.childNodes].filter(node =>
        node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join("").trim() ===
        ${JSON.stringify(label)} && entry.getClientRects().length)?.querySelector(${JSON.stringify(tag)});
      if (!field) return false;
      field.id = "evolution-pilot-input";
      return true;
    })()`), label));
    await fill("#evolution-pilot-input", value);
  }
  await details("Rolling plan and preferences");
  await see("Seven-day plan");
  await see("No task-order preference saved");
  await see("Availability unknown");
  await click("Confirm future availability");
  await input("Available minutes for this day", "input", "105");
  await click("Save confirmed day");
  await poll(async () => assert.equal((await settings()).futureDays[0].minutes, 105));
  const confirmed = (await settings()).futureDays[0];
  await details("What if this day has less time?");
  await input("Reduced minutes for " + confirmed.date, "input", "60");
  await click("Compare reduced time");
  await see(confirmed.date + " with 60 minutes");
  assert.equal((await settings()).futureDays[0].minutes, 105);
  await click("Clear time comparison");
  await click("Dismiss confirm habit effort");
  await click("Show dismissed recommendations");
  await see("Confirm habit effort");
  await click("Try another order");
  await see("The confirmed days and commitments are unchanged in this preview.");
  await click("Dismiss comparison");
  assert.ok(!(await settings()).orderPreference);
  await click("Try another order");
  await click("Remember shorter work first");
  await see("Uses your confirmed preference");
  assert.equal((await settings()).orderPreference.enabled, true);
  await click("Disable preference");
  await see("Shorter-work preference is saved and turned off.");
  assert.equal((await settings()).orderPreference.enabled, false);
  await click("Reset ordering preference");
  await see("No task-order preference saved");
  assert.ok(!(await settings()).orderPreference);
  // Keep one explicitly saved disabled preference to check backup compatibility.
  await click("Try another order");
  await click("Remember shorter work first");
  await click("Disable preference");
  const canonical = rows => rows.filter(row => row.collection !== "atlas-planning-inputs");
  assert.deepEqual(canonical(await inventory(workspace)), canonical(before));
  const target = before.find(row => row.collection === "tasks" && row.value.record.title === "Synthetic standalone task");
  assert.ok(target);
  const next = target.value.record.priority === "high" ? "low" : "high";
  await input("Task to adjust", "select", String(target.value.record.id));
  await input("Proposed priority", "select", next);
  await click("Preview priority change");
  await see("Priority from " + target.value.record.priority + " to " + next);
  await click("Cancel review");
  await see("Review cancelled. Nothing was applied.");
  assert.deepEqual(canonical(await inventory(workspace)), canonical(before));
  await click("Preview priority change");
  await see("Priority from " + target.value.record.priority + " to " + next);
  await evaluate("document.querySelector('section[aria-label=\"Exact priority preview\"]').scrollIntoView({ block: 'start' })");
  await screenshot("evolution-priority-preview");
  const renderMs = [];
  for (const width of [390, 768, 1366]) {
    await viewport(width);
    await evaluate(`[...document.querySelectorAll("h3")].find(node => node.textContent === "Seven-day plan")?.scrollIntoView({ block: "start" })`);
    assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth && document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth"));
    assert.ok(await evaluate(`[...document.querySelectorAll("label")].find(label =>
      label.firstChild?.textContent === "Future date")?.querySelector("select").clientWidth >= 150`), "Future date must remain readable");
    renderMs.push(await evaluate(`new Promise(resolve => {
      const start = performance.now();
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(Math.round(performance.now() - start))));
    })`));
    await screenshot("evolution-rolling-" + width);
  }
  await changeNetwork(true);
  assert.equal(await evaluate("navigator.onLine"), false);
  await evaluate(`(() => {
    const button = [...document.querySelectorAll("button")].find(node => node.textContent.trim() === "Approve priority change");
    button.click();
    button.click();
  })()`);
  await see("Task priority saved on this device.");
  await changeNetwork(false);
  const expected = canonical(before).map(row => {
    if (row.collection === "tasks" && row.id === target.id) return { ...row, value: { ...row.value, record: { ...row.value.record, priority: next } } };
    if (row.collection === "local-revisions" && row.id === "tasks") return { ...row, value: { ...row.value, revision: row.value.revision + 1 } };
    return row;
  });
  assert.deepEqual(canonical(await inventory(workspace)), expected);
  console.log(JSON.stringify({ evolution: "rolling preferences and exact local approval", widths: [390, 768, 1366], renderMs,
    confirmedFutureDays: 1, writes: 1, offlineApproval: true, noHistoryOrXpChanges: true }));
}
