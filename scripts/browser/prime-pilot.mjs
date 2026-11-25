import assert from "node:assert/strict";

export async function runPrimePilot({ click, see, fill, evaluate, key, poll, viewport, screenshot, inventory, selector }) {
  const workspace = (await selector()).active;
  const dataset = "atlas-planning-inputs";
  const before = await inventory(workspace);
  const canonical = rows => rows.filter(row => row.collection !== dataset);
  const planText = () => evaluate("document.querySelector('section[aria-label=\"Recommended daily plan\"]')?.innerText");
  const planContains = text => poll(async () => assert.ok((await planText())?.includes(text), text));
  const labeledInput = async (label, type, value) => {
    const id = "prime-pilot-field";
    await poll(async () => assert.equal(await evaluate(`(() => {
      document.getElementById(${JSON.stringify(id)})?.removeAttribute("id");
      const name = ${JSON.stringify(label)};
      const field = Array.from(document.querySelectorAll("label")).find(node =>
        [...node.childNodes].filter(child => child.nodeType === Node.TEXT_NODE).map(child => child.textContent).join("").trim() === name &&
        node.getClientRects().length)?.querySelector(${JSON.stringify(type)});
      if (!field) return false;
      field.id = ${JSON.stringify(id)};
      return true;
    })()`), true, label));
    await fill("#" + id, value);
  };
  const summary = async label => {
    await poll(async () => assert.equal(await evaluate(`(() => {
      const el = [...document.querySelectorAll("summary")].find(row => row.innerText.trim().startsWith(${JSON.stringify(label)}));
      if (!el) return false;
      el.focus();
      if (document.activeElement !== el) return false;
      el.click();
      return true;
    })()`), true, label));
  };
  const selectTask = async (title) => {
    const value = await poll(async () => {
      const found = await evaluate(`[...document.querySelectorAll("[data-atlas-prime] select option")].find(item =>
        item.text === ${JSON.stringify(title)})?.value`);
      assert.ok(found);
      return found;
    });
    await labeledInput("Task or habit to estimate", "select", value);
  };
  await see("Today’s situation");
  await planContains("current priority order");
  await click("Set today’s capacity");
  await labeledInput("Available minutes today", "input", "210");
  await evaluate('document.getElementById("prime-pilot-field").focus()');
  await key("Tab");
  assert.equal(await evaluate("document.activeElement.tagName"), "SUMMARY");
  await summary("Time windows, commitments and breaks");
  await labeledInput("Buffer minutes", "input", "10");
  await labeledInput("Break minutes after each session", "input", "5");
  await click("Add time window");
  await labeledInput("Window 1 start", "input", "07:15");
  await labeledInput("Window 1 end", "input", "12:00");
  await click("Add commitment");
  await labeledInput("Name", "input", "Protected laboratory appointment");
  await labeledInput("Commitment 1 start", "input", "09:00");
  await labeledInput("Commitment 1 end", "input", "09:30");
  await click("Save day plan inputs");
  await planContains("170");
  for (const [title, duration] of [["Synthetic outline task", "90"], ["Synthetic standalone task", "50"]]) {
    await selectTask(title);
    await labeledInput("Estimated minutes", "input", duration);
    await click("Save effort estimate");
    await planContains(duration + " min reserved");
  }
  await planContains("07:15–08:45");
  await planContains("Protected commitments (1)");
  await see("Fits under today’s assumptions");
  await summary("Alternative · fit shorter work first");
  // The alternative is visibly rendered before closing its details.
  await poll(async () => assert.ok(await evaluate(`[...document.querySelectorAll("details")].some(el =>
    el.open && el.querySelector("summary")?.textContent.includes("fit shorter work first") && el.innerText.includes("min reserved"))`)));
  await summary("Alternative · fit shorter work first");
  await labeledInput("New available minutes", "input", "100");
  await click("Compare scenario");
  await see("1 moved out of the plan");
  await see("Deferred: Synthetic outline task");
  assert.ok((await planText()).includes("90 min reserved"));
  const saved = await inventory(workspace);
  assert.deepEqual(canonical(saved), canonical(before));
  assert.equal(saved.filter(row => row.collection === dataset).length, 1);
  const rendering = [];
  for (const width of [390, 768, 1366]) {
    await viewport(width);
    await evaluate("document.querySelector('section[aria-label=\"Recommended daily plan\"]').scrollIntoView({ block: 'start' })");
    assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
    assert.ok(await evaluate('document.querySelector("main").scrollWidth <= document.querySelector("main").clientWidth'));
    rendering.push(await evaluate(`new Promise(resolve => {
      const start = performance.now();
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(Math.round(performance.now() - start))));
    })`));
    await screenshot("atlas-prime-" + width);
  }
  await evaluate("document.querySelector('section[aria-label=\"Scenario comparison\"]').scrollIntoView({ block: 'start' })");
  await screenshot("atlas-prime-scenario");
  await click("Planning");
  await summary("Check goal feasibility with ATLAS");
  await see("Fits under today’s assumptions");
  await click("Tasks");
  await summary("Review what fits today with ATLAS");
  await see("fits in today’s plan");
  await click("Open ATLAS plan");
  await planContains("90 min reserved");
  assert.ok(!(await evaluate("document.body.innerText")).includes("Temporary plan"));
  assert.deepEqual(await inventory(workspace), saved);
  console.log(JSON.stringify({ prime: "browser", widths: [390, 768, 1366], twoFrameMs: rendering, exactCanonicalRecords: true }));
}
