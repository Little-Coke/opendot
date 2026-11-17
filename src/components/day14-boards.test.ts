// @vitest-environment jsdom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MCP_CONSENT_LABEL } from "@/lib/capability-profile";
import { SCHEDULE_APPROVAL_NOTE, SCHEDULE_EMPTY } from "@/lib/schedule-profile";
import { USAGE_EMPTY } from "@/lib/usage-profile";
import { CapabilityBoard } from "./capability-board";
import { PwaClient } from "./pwa-client";
import { RoutineEntry } from "./routine-entry";
import { ScheduleBoard } from "./schedule-board";
import { UsageBoard } from "./usage-board";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/settings",
}));

let container: HTMLDivElement;
let root: Root;
let fetcher: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  fetcher = vi.fn(async (url: string) => {
    if (String(url).startsWith("/api/schedules")) {
      return Response.json({
        schedules: [],
        approvals: [],
        approvalMessage: SCHEDULE_APPROVAL_NOTE,
        recorded: [],
        checkedAt: 1,
      });
    }
    if (String(url).startsWith("/api/usage")) {
      return Response.json({ rows: [], totals: { turns: 0, promptTokens: 0, completionTokens: 0 }, emptyMessage: USAGE_EMPTY });
    }
    if (String(url).startsWith("/api/capabilities")) {
      return Response.json({
        capabilities: [
          {
            id: "cap_0123456789abcdef",
            kind: "mcp",
            name: "日历",
            summary: "只登记",
            locator: "https://example.com/mcp",
            enabled: false,
            consentedAt: null,
            createdAt: 1,
            updatedAt: 1,
          },
        ],
      });
    }
    return Response.json({ ok: false }, { status: 503 });
  });
  vi.stubGlobal("fetch", fetcher);
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { register: vi.fn(async () => ({})) },
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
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

it("explains empty schedules and does not run a sentence it cannot parse", async () => {
  await act(async () => {
    root.render(createElement(ScheduleBoard));
  });
  await flush();
  expect(container.textContent).toContain(SCHEDULE_EMPTY);
  expect(container.textContent).toContain("不能批准或拒绝");
  const labels = [...container.querySelectorAll("button")].map((button) => button.textContent ?? "");
  expect(labels.some((label) => /批准|拒绝|执行/.test(label))).toBe(false);
  const input = container.querySelector("input.field") as HTMLInputElement;
  await act(async () => setInput(input, "一会儿再说"));
  await act(async () => {
    container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  expect(container.textContent).toContain("这句话还认不出来");
  expect(fetcher.mock.calls.some((call) => String(call[0]) === "/api/schedules" && call[1]?.method === "POST")).toBe(false);
});

it("shows an empty usage export", async () => {
  await act(async () => {
    root.render(createElement(UsageBoard));
  });
  await flush();
  expect(container.textContent).toContain(USAGE_EMPTY);
  expect(container.querySelector('a[href="/api/usage?format=csv"]')?.textContent).toBe("导出 CSV");
});

it("asks before the first MCP enable and does not offer to launch it", async () => {
  await act(async () => {
    root.render(createElement(CapabilityBoard));
  });
  await flush();
  expect(container.textContent).toContain(MCP_CONSENT_LABEL);
  expect(container.textContent).toContain("不会启动宿主机上的进程");
  const button = [...container.querySelectorAll("button")].find((item) => item.textContent === "启用");
  await act(async () => {
    button?.click();
  });
  expect(container.textContent).toContain("需要你的同意");
  expect(fetcher.mock.calls.some((call) => String(call[0]).includes("/api/capabilities/cap_"))).toBe(false);
  const labels = [...container.querySelectorAll("button")].map((item) => item.textContent ?? "");
  expect(labels.some((label) => /运行|连接|启动进程/.test(label))).toBe(false);
});

it("shows the offline message and retry, and can offer install", async () => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
  const prompt = vi.fn(async () => undefined);
  await act(async () => {
    root.render(createElement(PwaClient));
  });
  await flush();
  expect(container.textContent).toContain("无法连接服务端");
  const retry = [...container.querySelectorAll("button")].find((button) => button.textContent === "重试");
  await act(async () => {
    retry?.click();
  });
  await flush();
  expect(container.textContent).toContain("无法连接服务端");
  const event = new Event("beforeinstallprompt", { cancelable: true });
  Object.assign(event, { prompt });
  await act(async () => {
    window.dispatchEvent(event);
  });
  const install = [...container.querySelectorAll("button")].find((button) => button.textContent === "安装到设备");
  expect(install).toBeTruthy();
  await act(async () => {
    install?.click();
  });
  await flush();
  expect(prompt).toHaveBeenCalled();
  expect(navigator.serviceWorker.register).toHaveBeenCalledWith("/sw.js");
});

it("links the three day-14 pages from settings copy", async () => {
  await act(async () => {
    root.render(createElement(RoutineEntry));
  });
  expect(container.querySelector('a[href="/schedules"]')?.textContent).toBe("定时任务");
  expect(container.querySelector('a[href="/usage"]')?.textContent).toBe("用量");
  expect(container.querySelector('a[href="/capabilities"]')?.textContent).toBe("能力库");
  expect(container.textContent).toContain("无法连接服务端");
  expect(container.textContent).toContain("不能在这里批准或拒绝");
});
