import { afterEach, expect, it, vi } from "vitest";
import { refreshInboxCount, resetInboxClient, subscribeInbox } from "./inbox-client";
import {
  APPROVAL_EMPTY_MESSAGE,
  DEVICE_READ_LIMIT,
  buildInbox,
  readInboxCount,
  type InboxSource,
} from "./inbox";
import { filterGoals, type WorkGoal, type WorkStatus } from "./work-profile";

function goal(id: string, status: WorkStatus, extra: Partial<WorkGoal> = {}): WorkGoal {
  return {
    id,
    goal: `目标${id.slice(-1)}`,
    criteria: ["完成"],
    workspace: "个人",
    nextStep: "下一步",
    maxRuns: 10,
    runsUsed: 1,
    requiresDevice: false,
    status,
    runStatus: status === "active" || status === "needs_you" ? "running" : null,
    attention: null,
    attentionNote: "",
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  };
}

afterEach(() => {
  resetInboxClient();
  vi.unstubAllGlobals();
});

it("uses the same goals as the needs-you filter and reserves approval", () => {
  const device = goal("goal_aaaaaaaaaaaaaaaa", "needs_you", {
    goal: "导出照片",
    requiresDevice: true,
    attention: "device",
    attentionNote: "读取这一张照片",
    updatedAt: 30,
  });
  const input = goal("goal_bbbbbbbbbbbbbbbb", "needs_you", {
    goal: "确认标题",
    requiresDevice: true,
    attention: "input",
    attentionNote: "请确认标题",
    updatedAt: 20,
  });
  const legacy = goal("goal_cccccccccccccccc", "needs_you", {
    goal: "旧的设备委托",
    requiresDevice: true,
    nextStep: "打开相册",
    updatedAt: 10,
  });
  const active = goal("goal_dddddddddddddddd", "active", { requiresDevice: true });
  const sources: InboxSource[] = [
    { goal: active, runId: "run_aaaaaaaaaaaaaaaa" },
    { goal: legacy, runId: null },
    { goal: input, runId: "run_bbbbbbbbbbbbbbbb" },
    { goal: device, runId: "run_cccccccccccccccc" },
    { goal: goal("goal_eeeeeeeeeeeeeeee", "planned"), runId: null },
    { goal: goal("goal_ffffffffffffffff", "done"), runId: null },
  ];
  const inbox = buildInbox(sources);
  const needsYou = filterGoals(
    sources.map((source) => source.goal),
    "needs_you",
  );
  expect(inbox.items.map((item) => item.goalId).sort()).toEqual(needsYou.map((item) => item.id).sort());
  expect(inbox.count).toBe(3);
  expect(inbox.items.map((item) => item.kind)).toEqual(["device", "input", "device"]);
  expect(inbox.items[0]).toMatchObject({
    limit: DEVICE_READ_LIMIT,
    href: "/work/goal_aaaaaaaaaaaaaaaa",
    runId: "run_cccccccccccccccc",
    note: "读取这一张照片",
  });
  expect(inbox.items[1]?.limit).toBeNull();
  expect(inbox.items[2]).toMatchObject({ note: "打开相册", limit: DEVICE_READ_LIMIT, runId: null });
  expect(inbox.approvals).toEqual([]);
  expect(inbox.approvalMessage).toBe(APPROVAL_EMPTY_MESSAGE);
  expect(inbox.approvalMessage).toContain("不能批准或拒绝");
  expect(readInboxCount(inbox)).toBe(3);
  expect(readInboxCount({ displayName: "阿越" })).toBeNull();
  expect(readInboxCount({ count: -1 })).toBeNull();
  expect(readInboxCount({ count: 1.5 })).toBeNull();
  expect(readInboxCount(null)).toBeNull();
});

it("updates subscribers when the unhandled count changes", async () => {
  const seen: number[] = [];
  subscribeInbox((count) => seen.push(count));
  vi.stubGlobal("fetch", async () => Response.json({ count: 2 }));
  await refreshInboxCount();
  vi.stubGlobal("fetch", async () => Response.json({ count: 0 }));
  await refreshInboxCount();
  expect(seen).toEqual([0, 2, 0]);
});
