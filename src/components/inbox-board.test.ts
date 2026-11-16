// @vitest-environment jsdom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { APPROVAL_EMPTY_MESSAGE, DEVICE_READ_LIMIT, type ApprovalRequest, type InboxItem } from "@/lib/inbox";
import { refreshInboxCount, resetInboxClient } from "@/lib/inbox-client";
import { resetPreferenceClient } from "@/lib/preference-client";
import { DEFAULT_PREFERENCES } from "@/lib/preference-profile";
import { InboxBoard } from "./inbox-board";
import { Shell } from "./shell";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
}));

const device: InboxItem = {
  id: "goal_0123456789abcdef",
  goalId: "goal_0123456789abcdef",
  runId: "run_0123456789abcdef",
  kind: "device",
  title: "导出照片",
  note: "读取这一张照片",
  workspace: "个人",
  limit: DEVICE_READ_LIMIT,
  href: "/work/goal_0123456789abcdef",
  updatedAt: 10,
};

const approval: ApprovalRequest = {
  id: "ap_0123456789abcdef",
  goalId: device.goalId,
  kind: "approval",
  title: "发送邮件",
  exact: "你好",
  href: device.href,
};

let container: HTMLDivElement;
let root: Root;
let inboxCount = 1;
let fetcher: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  localStorage.clear();
  resetPreferenceClient();
  resetInboxClient();
  inboxCount = 1;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  fetcher = vi.fn(async (url: string, options?: RequestInit) => {
    if (options?.method === "POST") {
      inboxCount = 0;
      return Response.json({ goal: { status: "active" } });
    }
    if (String(url) === "/api/inbox") {
      return Response.json({
        items: inboxCount === 0 ? [] : [device],
        count: inboxCount,
        approvals: inboxCount === 0 ? [] : [approval],
        approvalMessage: APPROVAL_EMPTY_MESSAGE,
      });
    }
    return Response.json(DEFAULT_PREFERENCES);
  });
  vi.stubGlobal("fetch", fetcher);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  resetPreferenceClient();
  resetInboxClient();
  localStorage.clear();
  vi.unstubAllGlobals();
});

async function flush() {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

function setInput(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

it("shows device limits and an approval explanation without approval buttons", async () => {
  await act(async () => {
    root.render(createElement(InboxBoard));
  });
  await flush();
  expect(container.textContent).toContain("未处理 1 项");
  expect(container.textContent).toContain(DEVICE_READ_LIMIT);
  expect(container.textContent).toContain("查看任务与审批");
  expect(container.querySelector('a[href="/work/goal_0123456789abcdef"]')).not.toBeNull();
  expect(container.textContent).toContain("现在不能批准或拒绝");
  expect(container.textContent).toContain("已有 1 条待批准资料");
  expect(container.textContent).toContain("暂时没有等待输入的委托");
  const labels = [...container.querySelectorAll("button")].map((button) => button.textContent ?? "");
  expect(labels.some((label) => label.includes("批准") || label.includes("拒绝"))).toBe(false);

  const button = [...container.querySelectorAll("button")].find((item) => item.textContent === "记下这一次读取");
  await act(async () => {
    button?.click();
  });
  expect(container.textContent).toContain("请填写这一次读取了什么");
  expect(fetcher.mock.calls.some(([, options]) => options?.method === "POST")).toBe(false);

  const input = container.querySelector("input") as HTMLInputElement;
  await act(async () => {
    setInput(input, "从手机读取了这一张照片");
  });
  await act(async () => {
    button?.click();
  });
  await flush();
  const posted = fetcher.mock.calls.find(([, options]) => options?.method === "POST");
  expect(String(posted?.[0])).toBe("/api/work/goal_0123456789abcdef");
  expect(JSON.parse(String(posted?.[1].body))).toEqual({
    action: "resolve",
    note: "从手机读取了这一张照片",
  });
  expect(container.textContent).toContain("未处理 0 项");
  expect(container.textContent).toContain("已记下这一次读取。");
  expect(container.textContent).not.toContain("读取这一张照片");
});

it("shows the unhandled count on the desktop inbox link and the mobile work tab", async () => {
  inboxCount = 120;
  await act(async () => {
    root.render(createElement(Shell, null, "页面"));
  });
  await flush();
  const inbox = container.querySelector('a[href="/inbox"]');
  const work = container.querySelector('nav.mobile-nav a[href="/work"]');
  expect(inbox?.querySelector(".nav-count")?.textContent).toBe("99+");
  expect(inbox?.getAttribute("aria-label")).toBe("需要你处理，120 项未处理");
  expect(work?.querySelector(".nav-count")?.textContent).toBe("99+");
  expect(work?.getAttribute("aria-label")).toBe("工作，120 项未处理");
  expect(container.querySelector('a[href="/settings"] .nav-count')).toBeNull();

  inboxCount = 0;
  await act(async () => {
    await refreshInboxCount();
  });
  await flush();
  expect(container.querySelector(".nav-count")).toBeNull();
});
