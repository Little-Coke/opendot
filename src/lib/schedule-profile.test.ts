import { expect, it } from "vitest";
import {
  describeRule,
  hasSideEffect,
  nextCron,
  parseScheduleInput,
  parseSchedulePhrase,
} from "./schedule-profile";

const morning = new Date(2026, 10, 17, 10, 0, 0, 0).getTime();

it("creates a daily reminder from one sentence without a side effect", () => {
  const parsed = parseSchedulePhrase("每天下午3点提醒我喝水", morning);
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) return;
  expect(parsed.value).toMatchObject({
    kind: "cron",
    cron: "0 15 * * *",
    action: "提醒我喝水",
    sideEffect: false,
  });
  expect(nextCron(parsed.value.cron ?? "", morning)).toBe(new Date(2026, 10, 17, 15, 0, 0, 0).getTime());
});

it("accepts weekly, workday, weekend, interval, hourly, and absolute times", () => {
  const weekly = parseSchedulePhrase("每周一上午10点写成稿", morning);
  expect(weekly.ok && weekly.value).toMatchObject({ kind: "cron", cron: "0 10 * * 1", sideEffect: true });
  const workday = parseSchedulePhrase("每个工作日上午9点汇总进度", morning);
  expect(workday.ok && workday.value).toMatchObject({ cron: "0 9 * * 1-5", sideEffect: false });
  const weekend = parseSchedulePhrase("每周末下午4点提醒休息", morning);
  expect(weekend.ok && weekend.value).toMatchObject({ cron: "0 16 * * 0,6", sideEffect: false });
  const interval = parseSchedulePhrase("每隔30分钟检查收件箱", morning);
  expect(interval.ok && interval.value).toMatchObject({
    kind: "interval",
    intervalMs: 30 * 60_000,
    action: "检查收件箱",
    sideEffect: false,
  });
  const chinese = parseSchedulePhrase("每隔两小时提醒站起来", morning);
  expect(chinese.ok && chinese.value.intervalMs).toBe(2 * 3_600_000);
  const hourly = parseSchedulePhrase("每小时查看日历", morning);
  expect(hourly.ok && hourly.value).toMatchObject({ kind: "interval", intervalMs: 3_600_000, sideEffect: false });
  const once = parseSchedulePhrase("明天下午5点发送周报", morning);
  expect(once.ok && once.value).toMatchObject({
    kind: "once",
    runAt: new Date(2026, 10, 18, 17, 0, 0, 0).getTime(),
    action: "发送周报",
    sideEffect: true,
  });
  const absolute = parseSchedulePhrase("2026-11-18 09:00 提醒开会", morning);
  expect(absolute.ok && absolute.value).toMatchObject({
    kind: "once",
    runAt: new Date(2026, 10, 18, 9, 0, 0, 0).getTime(),
    sideEffect: false,
  });
  const cron = parseSchedulePhrase("cron 0 9 * * 1-5 打开日报", morning);
  expect(cron.ok && cron.value).toMatchObject({ kind: "cron", cron: "0 9 * * 1-5", action: "打开日报" });
});

it("rejects unclear sentences, past times, and invalid cron", () => {
  expect(parseSchedulePhrase("一会儿再说", morning).ok).toBe(false);
  expect(parseSchedulePhrase("今天下午3点提醒喝水", new Date(2026, 10, 17, 16, 0, 0, 0).getTime()).ok).toBe(false);
  expect(parseSchedulePhrase("2026-02-31 09:00 提醒开会", morning).ok).toBe(false);
  const invalid = parseScheduleInput({ kind: "cron", cron: "60 1 * * *", action: "提醒" }, morning);
  expect(invalid.ok).toBe(false);
  const impossible = parseScheduleInput({ kind: "cron", cron: "0 0 31 2 *", action: "提醒" }, morning);
  expect(impossible.ok).toBe(false);
  expect(parseScheduleInput({ kind: "interval", every: 0, unit: "minute", action: "检查" }, morning).ok).toBe(false);
  expect(hasSideEffect("删除草稿")).toBe(true);
  expect(hasSideEffect("提醒我喝水")).toBe(false);
});

it("accepts structured cron, interval, and once, and describes them", () => {
  const cron = parseScheduleInput(
    { kind: "cron", cron: "*/15 9 * * 1-5", action: "检查日历", phrase: "工作日检查" },
    morning,
  );
  expect(cron.ok).toBe(true);
  if (!cron.ok) return;
  expect(describeRule(cron.value)).toBe("cron */15 9 * * 1-5");
  expect(nextCron("*/15 9 * * 1-5", new Date(2026, 10, 17, 9, 1, 0, 0).getTime())).toBe(
    new Date(2026, 10, 17, 9, 15, 0, 0).getTime(),
  );
  const interval = parseScheduleInput({ kind: "interval", every: 2, unit: "hour", action: "保存笔记" }, morning);
  expect(interval.ok && interval.value.sideEffect).toBe(true);
  if (interval.ok) expect(describeRule(interval.value)).toBe("每隔 2 小时");
  const once = parseScheduleInput({ kind: "once", runAt: "2026-11-18 09:30", action: "提醒开会" }, morning);
  expect(once.ok && once.value.runAt).toBe(new Date(2026, 10, 18, 9, 30, 0, 0).getTime());
});
