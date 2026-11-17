import { chmodSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { ChatStore } from "./chat-store";
import { CATCH_UP_LIMIT } from "./schedule-profile";
import { ScheduleStore } from "./schedules";
import { WorkStore } from "./work";

let directory = "";

function open() {
  directory = mkdtempSync(join(tmpdir(), "opendot-schedules-"));
  return new ScheduleStore(directory);
}

afterEach(() => {
  if (directory) rmSync(directory, { recursive: true, force: true });
  directory = "";
});

const morning = new Date(2026, 10, 17, 10, 0, 0, 0).getTime();

it("stores schedules in schedules.sqlite and keeps the file private", () => {
  const store = open();
  chmodSync(join(directory, "schedules.sqlite"), 0o644);
  store.db.close();
  const again = new ScheduleStore(directory);
  expect(statSync(join(directory, "schedules.sqlite")).mode & 0o777).toBe(0o600);
  expect(statSync(join(directory, "schedules.sqlite-wal")).mode & 0o777).toBe(0o600);
  const created = again.create({ phrase: "每天下午3点提醒我喝水" }, morning);
  expect(created.sideEffect).toBe(false);
  expect(created.nextRunAt).toBe(new Date(2026, 10, 17, 15, 0, 0, 0).getTime());
  expect(readdirSync(directory).some((name) => name.startsWith("opendot"))).toBe(false);
  again.db.close();
});

it("turns a due side effect into one pending approval and does not run it again", () => {
  const store = open();
  const created = store.create({ phrase: "明天下午5点发送周报" }, morning);
  expect(created.sideEffect).toBe(true);
  const before = store.tick(created.nextRunAt - 1);
  expect(before.recorded).toEqual([]);
  expect(before.approvals).toEqual([]);
  const due = store.tick(created.nextRunAt);
  expect(due.recorded).toEqual([
    expect.objectContaining({ scheduleId: created.id, outcome: "approval", dueAt: created.nextRunAt }),
  ]);
  expect(due.approvals).toEqual([
    {
      id: due.recorded[0]?.approvalId,
      goalId: created.id,
      kind: "approval",
      title: "明天下午5点发送周报",
      exact: "发送周报",
      href: "/schedules",
    },
  ]);
  expect(due.approvalMessage).toContain("不能批准或拒绝");
  expect(due.schedules[0]).toMatchObject({ enabled: false, lastOutcome: "approval" });
  const again = store.tick(created.nextRunAt + 60_000);
  expect(again.recorded).toEqual([]);
  expect(again.approvals).toHaveLength(1);
  expect(() => store.setEnabled(created.id, true, created.nextRunAt + 60_000)).toThrow(/不能再打开/);
  store.db.close();
});

it("records a reminder without an approval, and catches up at most eight times", () => {
  const store = open();
  const reminder = store.create({ phrase: "每隔30分钟检查收件箱" }, morning);
  const fired = store.tick(reminder.nextRunAt);
  expect(fired.recorded.map((item) => item.outcome)).toEqual(["reminder"]);
  expect(fired.approvals).toEqual([]);
  expect(fired.schedules[0]).toMatchObject({
    enabled: true,
    lastOutcome: "reminder",
    nextRunAt: reminder.nextRunAt + 30 * 60_000,
  });

  const burst = store.create({ kind: "interval", every: 1, unit: "minute", action: "检查时钟" }, morning);
  store.db.prepare("UPDATE schedules SET next_run_at = ? WHERE id = ?").run(morning - 60 * 60_000, burst.id);
  const caught = store.tick(morning);
  expect(caught.recorded.filter((item) => item.scheduleId === burst.id)).toHaveLength(CATCH_UP_LIMIT);
  const updated = store.get(burst.id);
  expect(updated?.nextRunAt).toBeGreaterThan(morning);
  expect(caught.approvals).toEqual([]);
  store.db.close();
});

it("does not change chat turns or work goals", () => {
  const store = open();
  const chat = new ChatStore(directory);
  const turn = chat.begin("day14", "聊天原文");
  chat.complete(turn.id, turn.attempt, "回复还在", "demo", { prompt_tokens: 3, completion_tokens: 4 });
  const work = new WorkStore(directory);
  const goal = work.create({
    goal: "整理纪要",
    criteria: ["写好"],
    workspace: "个人",
    nextStep: "列出会议",
    maxRuns: 10,
  });
  const beforeTables = work.db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((row) => String(row.name));
  const schedule = store.create({ phrase: "2026-11-18 09:00 删除草稿" }, morning);
  store.tick(schedule.nextRunAt);
  expect(chat.history()[0]).toMatchObject({ content: "聊天原文", reply: "回复还在", promptTokens: 3 });
  expect(work.get(goal.id)?.goal).toBe("整理纪要");
  expect(
    work.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => String(row.name)),
  ).toEqual(beforeTables);
  expect(store.pendingApprovals()[0]).toMatchObject({ exact: "删除草稿", kind: "approval" });
  chat.db.close();
  work.db.close();
  store.db.close();
});

it("can pause a recurring task and keeps the approval after deletion", () => {
  const store = open();
  const created = store.create({ kind: "cron", cron: "0 9 * * *", action: "发送日报", phrase: "日报" }, morning);
  const paused = store.setEnabled(created.id, false, morning);
  expect(paused.enabled).toBe(false);
  expect(store.tick(created.nextRunAt).recorded).toEqual([]);
  const resumed = store.setEnabled(created.id, true, morning);
  expect(resumed.enabled).toBe(true);
  expect(resumed.nextRunAt).toBeGreaterThan(morning);
  store.db.prepare("UPDATE schedules SET next_run_at = ? WHERE id = ?").run(morning, created.id);
  store.tick(morning);
  store.remove(created.id);
  expect(store.list()).toEqual([]);
  expect(store.pendingApprovals()).toHaveLength(1);
  expect(() => store.remove(created.id)).toThrow(/找不到/);
  store.db.close();
});
