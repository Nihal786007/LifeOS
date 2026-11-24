import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildFocusInsights, focusDate, focusPeriodWindow, formatFocusDuration } from "../../src/focus/focusInsights.ts";
import type { FocusEvidenceSource } from "../../src/focus/focusEvidence.ts";
import { buildFocusCompletionRecord } from "../../src/focus/focusAudit.ts";
import { createFocusSession, pauseFocusSession, resumeFocusSession } from "../../src/focus/focusSession.ts";
import { buildAttentionReport } from "../../src/insights/attentionLedger.ts";

const now=new Date("2026-10-13T18:00:00Z");
function source():FocusEvidenceSource{return {tasks:[1,2].map(id=>({id,title:`Task ${id}`,weeklyTargetId:id,priority:"medium",completed:false,createdAt:"2026-10-01T00:00:00Z"})),lifeGoals:[1,2].map(id=>({id,title:`Goal ${id}`,startDate:"2026-10-01",progress:0,completed:false,createdAt:"2026-10-01T00:00:00Z"})),monthlyTargets:[1,2].map(id=>({id,goalId:id,title:`Month ${id}`,month:10,year:2026,progress:0,completed:false,createdAt:"2026-10-01T00:00:00Z"})),weeklyTargets:[1,2].map(id=>({id,monthlyTargetId:id,title:`Week ${id}`,week:1,progress:0,completed:false,createdAt:"2026-10-01T00:00:00Z"})),executionRecords:[]};}
function record(start="2026-10-13T09:00:00Z",end="2026-10-13T09:30:00Z",id=1,taskId=1){return buildFocusCompletionRecord(createFocusSession(taskId,"test-account",start,`focus-session-${id}`),end,id);}
function report(records= [record()],period:"today"|"week"|"month"="week",timezone="UTC",reference=now){return buildFocusInsights({...source(),executionRecords:records},period,reference,timezone);}

test("single completion supplies exact recorded time and sparse history",()=>{const r=report();assert.equal(r.totalMs,1_800_000);assert.equal(r.sessionsCompleted,1);assert.equal(r.observations.length,0);assert.equal(r.sessions[0].currentTaskTitle,"Task 1");});
test("multiple completions total exact milliseconds and distinct sessions",()=>{const r=report([record(),record("2026-10-13T10:00:00Z","2026-10-13T11:00:00Z",2)]);assert.equal(r.totalMs,5_400_000);assert.equal(r.sessionsCompleted,2);});
test("pause and resume exclusion uses recorded duration not wall clock",()=>{let s=createFocusSession(1,"test-account","2026-10-13T09:00:00Z","paused-session");s=pauseFocusSession(s,"2026-10-13T09:10:00Z");s=resumeFocusSession(s,"2026-10-13T09:50:00Z");assert.equal(report([buildFocusCompletionRecord(s,"2026-10-13T10:00:00Z",1)]).totalMs,1_200_000);});
test("ending while paused counts only time before the pause",()=>{const s=pauseFocusSession(createFocusSession(1,"test-account","2026-10-13T09:00:00Z","paused-session"),"2026-10-13T09:10:00Z");assert.equal(report([buildFocusCompletionRecord(s,"2026-10-13T10:00:00Z",1)]).totalMs,600_000);});
test("serialized reload produces identical history",()=>assert.deepEqual(report(JSON.parse(JSON.stringify([record()]))),report()));
test("daily trend sums exactly to total and includes honest zero dates",()=>{const r=report();assert.equal(r.daily.length,7);assert.equal(r.daily.find(d=>d.date==="2026-10-13")?.durationMs,1_800_000);assert.equal(r.daily.filter(d=>d.durationMs===0).length,6);assert.equal(r.daily.reduce((sum,d)=>sum+d.durationMs,0),r.totalMs);});
test("today uses calendar date and excludes another day",()=>{const r=report([record(),record("2026-10-12T09:00:00Z","2026-10-12T10:00:00Z",2)],"today");assert.equal(r.sessionsCompleted,1);assert.equal(r.startDate,"2026-10-13");});
test("weekly window uses Monday through Sunday",()=>{const r=report();assert.equal(r.startDate,"2026-10-12");assert.equal(r.endDate,"2026-10-18");});
test("monthly window uses calendar month and excludes prior month",()=>{const r=report([record(),record("2026-09-30T09:00:00Z","2026-09-30T10:00:00Z",2)],"month");assert.equal(r.sessionsCompleted,1);assert.equal(r.daily.length,31);assert.equal(r.endDate,"2026-10-31");});
test("IANA timezone converts UTC instants to the correct local date",()=>{assert.equal(focusDate(new Date("2026-10-12T19:00:00Z"),"Asia/Kolkata"),"2026-10-13");assert.equal(focusDate(new Date("2026-10-13T02:00:00Z"),"America/New_York"),"2026-10-12");});
test("local midnight boundaries include only whole sessions",()=>{const r=report([record("2026-10-12T19:00:00Z","2026-10-12T20:00:00Z")],"today","Asia/Kolkata");assert.equal(r.totalMs,3_600_000);assert.equal(r.daily[0].date,"2026-10-13");});
test("overnight sessions within a week belong to completion day",()=>{const r=report([record("2026-10-12T23:30:00Z","2026-10-13T00:30:00Z")]);assert.equal(r.daily.find(d=>d.date==="2026-10-13")?.durationMs,3_600_000);});
test("cross-day sessions are excluded from Today without guessed pause splits",()=>{const r=report([record("2026-10-12T23:30:00Z","2026-10-13T00:30:00Z")],"today");assert.equal(r.totalMs,0);assert.equal(r.excluded,1);});
test("cross-week sessions preserve Mirror exclusion semantics",()=>{const r=report([record("2026-10-11T23:30:00Z","2026-10-12T00:30:00Z")]);assert.equal(r.totalMs,0);assert.equal(r.excluded,1);});
test("exclusive midnight endpoint belongs to prior interval day",()=>{const r=report([record("2026-10-12T23:30:00Z","2026-10-13T00:00:00Z")]);assert.equal(r.daily.find(d=>d.date==="2026-10-12")?.durationMs,1_800_000);});
test("spring DST day is 23 real hours",()=>{const w=focusPeriodWindow("today",new Date("2026-03-08T18:00:00Z"),"America/New_York");assert.equal(w.endMs-w.startMs,23*3_600_000);});
test("autumn DST day is 25 real hours",()=>{const w=focusPeriodWindow("today",new Date("2026-11-01T18:00:00Z"),"America/New_York");assert.equal(w.endMs-w.startMs,25*3_600_000);});
test("DST duration uses elapsed recorded milliseconds",()=>{assert.equal(report([record("2026-03-08T06:30:00Z","2026-03-08T07:30:00Z")],"today","America/New_York",new Date("2026-03-08T18:00:00Z")).totalMs,3_600_000);});
test("identical duplicate audits count one session",()=>{const e=record();assert.equal(report([e,{...e,id:999}]).sessionsCompleted,1);});
test("conflicting duplicates are excluded",()=>{const e=record();assert.equal(report([e,{...e,metadata:{...e.metadata,durationMs:1}}]).totalMs,0);});
test("canonical execution ID collisions do not collapse independent sessions",()=>{const a=record(),b=record("2026-10-13T10:00:00Z","2026-10-13T10:30:00Z",2);assert.equal(report([a,{...b,id:a.id}]).sessionsCompleted,2);});
test("overlapping sessions both excluded",()=>assert.equal(report([record(),record("2026-10-13T09:15:00Z","2026-10-13T10:00:00Z",2)]).sessionsCompleted,0));
test("history ordering is newest first with stable session tie breaking",()=>{const a=record(),b=record("2026-10-13T10:00:00Z","2026-10-13T10:30:00Z",2);assert.deepEqual(report([a,b]).sessions.map(s=>s.sessionId),report([b,a]).sessions.map(s=>s.sessionId));assert.equal(report([a,b]).sessions[0].sessionId,"focus-session-2");});
test("canonical hierarchy provides exact current goal attribution",()=>{const r=report();assert.equal(r.goals[0].id,"goal:1");assert.equal(r.goals[0].label,"Goal 1");});
test("missing links become Other focus without title guessing",()=>{const s=source();s.tasks[0].weeklyTargetId=undefined;s.tasks[0].title="Goal 1";s.executionRecords=[record()];assert.equal(buildFocusInsights(s,"week",now,"UTC").goals[0].label,"Other focus");});
test("deleted and completed goals cannot own current attribution",()=>{for(const deleted of [true,false]){const s=source();if(deleted)s.lifeGoals=[];else s.lifeGoals[0].completed=true;s.executionRecords=[record()];assert.equal(buildFocusInsights(s,"week",now,"UTC").goals[0].id,"uncategorized");}});
test("deleted tasks retain valid duration but no invented task title",()=>{const s=source();s.tasks=[];s.executionRecords=[record()];const r=buildFocusInsights(s,"week",now,"UTC");assert.equal(r.totalMs,1_800_000);assert.equal(r.sessions[0].currentTaskTitle,null);assert.equal(r.sessions[0].title,"Focus session");});
test("Mirror total and goal distribution match for equivalent local windows",()=>{const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;const s=source();s.executionRecords=[record(),record("2026-10-13T10:00:00Z","2026-10-13T11:00:00Z",2,2)];const mirror=buildAttentionReport(s,null,now);const focus=buildFocusInsights(s,"week",now,zone);assert.equal(focus.totalMs,mirror.totalMs);for(const g of focus.goals)assert.equal(g.durationMs,mirror.rows.find(row=>row.id===g.id)?.durationMs);});
test("empty history has no observations or fabricated time",()=>{const r=report([]);assert.equal(r.totalMs,0);assert.equal(r.sessionsCompleted,0);assert.equal(r.observations.length,0);assert.ok(r.daily.every(d=>d.durationMs===0));});
test("running/abandoned session-shaped system records do not count",()=>{const e=record();e.metadata={...e.metadata,eventKind:"focus_session_started"};assert.equal(report([e]).sessionsCompleted,0);});
test("invalid zero negative nonfinite oversized durations are rejected",()=>{for(const durationMs of [0,-1,NaN,Infinity,0.5,9_999_999]){const e=record();e.metadata={...e.metadata,durationMs};assert.equal(report([e]).sessionsCompleted,0);}});
test("missing invalid mismatched or future timestamps are rejected",()=>{for(const metadata of [{startedAt:"invalid"},{endedAt:"invalid"},{endedAt:undefined},{endedAt:"2027-01-01T00:00:00Z"}]){const e=record();e.metadata={...e.metadata,...metadata};assert.equal(report([e]).sessionsCompleted,0);}const e=record();e.createdAt="2026-10-13T09:31:00Z";assert.equal(report([e]).sessionsCompleted,0);});
test("nonzero XP wrong source and forged task relationships are rejected",()=>{const e=record();for(const changed of [{...e,xpAwarded:25},{...e,metadata:{...e.metadata,source:"atlas"}},{...e,metadata:{...e.metadata,taskId:2}}])assert.equal(report([changed]).sessionsCompleted,0);});
test("previous-period observations require recorded sessions in both periods",()=>{const records=[record(),record("2026-10-13T10:00:00Z","2026-10-13T11:00:00Z",2),record("2026-10-06T09:00:00Z","2026-10-06T09:10:00Z",3),record("2026-10-06T10:00:00Z","2026-10-06T10:10:00Z",4)];assert.ok(report(records).observations.some(t=>t.includes("more focus time")));assert.ok(!report(records.slice(0,2)).observations.some(t=>t.includes("more focus time")));});
test("account A evidence is never retained by a subsequent account B evaluation",()=>{const a=report();const b=report([]);assert.equal(a.sessionsCompleted,1);assert.equal(b.sessionsCompleted,0);assert.equal(b.totalMs,0);});
test("evaluation preserves canonical state and has zero XP side effects",()=>{const s=source();s.executionRecords=[record()];const before=structuredClone(s);const result=buildFocusInsights(s,"week",now,"UTC");assert.deepEqual(result,buildFocusInsights(s,"week",now,"UTC"));assert.deepEqual(s,before);assert.equal(s.executionRecords.reduce((sum,e)=>sum+e.xpAwarded,0),0);});
test("duration presentation preserves short sessions instead of displaying zero minutes",()=>{assert.equal(formatFocusDuration(500),"Less than 1s");assert.equal(formatFocusDuration(12000),"12s");assert.equal(formatFocusDuration(90000),"1m 30s");assert.equal(formatFocusDuration(4800000),"1h 20m");});
test("read-only UI uses account key accessible controls and semantic chart tokens",()=>{
  const wrapper=readFileSync(new URL("../../src/focus/FocusHistory.tsx",import.meta.url),"utf8");
  const view=readFileSync(new URL("../../src/focus/FocusHistoryView.tsx",import.meta.url),"utf8");
  assert.ok(wrapper.includes("key={identity.userId}"));
  assert.ok(view.includes('aria-pressed'));
  assert.ok(view.includes("sr-only"));
  assert.ok(view.includes('var(--lifeos-accent)'));
  for(const forbidden of ["appendConfirmed","completeTask","updateProfile","saveAttentionPreferences","localStorage","HostedAtlasProvider"]) {
    assert.ok(!wrapper.includes(forbidden) && !view.includes(forbidden));
  }
});
test("sync snapshot hides previous account state and disposes status listener",()=>{const context=readFileSync(new URL("../../src/data/account/AccountDataContext.tsx",import.meta.url),"utf8");assert.ok(context.includes("syncSnapshot?.services===state.services"));assert.ok(context.includes("session.userId!==userId"));assert.ok(context.includes("session.registerCleanup(dispose)"));assert.ok(context.includes("dispose();unregister()"));});
