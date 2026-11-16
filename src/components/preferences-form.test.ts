// @vitest-environment jsdom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { APPEARANCE_STORAGE_KEY } from "@/lib/appearance";
import { resetInboxClient } from "@/lib/inbox-client";
import { resetPreferenceClient } from "@/lib/preference-client";
import { DEFAULT_PREFERENCES } from "@/lib/preference-profile";
import { PreferencesForm } from "./preferences-form";
import { Shell } from "./shell";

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
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  localStorage.clear();
  resetPreferenceClient();
  resetInboxClient();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-palette");
  document.documentElement.removeAttribute("data-font");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  fetcher = vi.fn(async (_url: string, options?: RequestInit) => {
    if (options?.method === "PUT") return Response.json(JSON.parse(String(options.body)));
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
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

it("shows the saved profile and leaves the dot name alone", async () => {
  fetcher.mockImplementation(async () =>
    Response.json({
      ...DEFAULT_PREFERENCES,
      displayName: "阿越",
      avatar: "🌟",
    }),
  );
  await act(async () => {
    root.render(createElement(Shell, null, "页面"));
  });
  await flush();
  expect(container.textContent).toContain("小点");
  expect(container.textContent).toContain("阿越");
  expect(container.textContent).toContain("🌟");
  expect(container.textContent).not.toContain("记录员");
  expect(
    fetcher.mock.calls.every(([url]) => {
      const target = String(url);
      return target === "/api/preferences" || target === "/api/inbox";
    }),
  ).toBe(true);
  expect(fetcher.mock.calls.some(([url]) => String(url) === "/api/preferences")).toBe(true);
});

it("previews appearance and only saves preferences", async () => {
  await act(async () => {
    root.render(createElement(PreferencesForm));
  });
  await flush();
  expect(container.textContent).toContain("个人资料");
  expect(container.textContent).toContain("外观");
  expect(container.textContent).toContain("常规");
  expect(container.textContent).toContain("排队");
  expect(container.textContent).toContain("引导");
  expect(container.textContent).toContain("Ctrl+Shift+Enter 临时切换留给聊天模块接入");
  expect(container.textContent).toContain("不会改小点或其他 Dot 的名字");

  const dark = container.querySelector('input[name="theme"][value="dark"]') as HTMLInputElement;
  await act(async () => {
    dark.click();
  });
  expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  expect(JSON.parse(localStorage.getItem(APPEARANCE_STORAGE_KEY) || "{}").theme).toBe("system");

  const name = container.querySelector("input.field") as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "阿越");
    name.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const steer = container.querySelector('input[name="send-mode"][value="steer"]') as HTMLInputElement;
  await act(async () => {
    steer.click();
  });
  const save = [...container.querySelectorAll("button")].find((button) => button.textContent === "保存个人设置");
  await act(async () => {
    save?.click();
  });
  await flush();
  expect(container.textContent).toContain("已保存。刷新后仍然保留。");
  const put = fetcher.mock.calls.find(([, options]) => options?.method === "PUT");
  expect(String(put?.[0])).toBe("/api/preferences");
  expect(JSON.parse(String(put?.[1].body))).toMatchObject({
    displayName: "阿越",
    theme: "dark",
    sendMode: "steer",
  });
  expect(fetcher.mock.calls.some(([url]) => String(url).includes("/api/chat"))).toBe(false);
  expect(JSON.parse(localStorage.getItem(APPEARANCE_STORAGE_KEY) || "{}").theme).toBe("dark");
});
