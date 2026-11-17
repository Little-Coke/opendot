import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { CapabilityStore } from "./capabilities";
import { MCP_CONSENT_ERROR } from "./capability-profile";
import { ChatStore } from "./chat-store";

let directory = "";

function open() {
  directory = mkdtempSync(join(tmpdir(), "opendot-capabilities-"));
  return new CapabilityStore(directory);
}

afterEach(() => {
  if (directory) rmSync(directory, { recursive: true, force: true });
  directory = "";
});

it("keeps the capability database private and away from chat", () => {
  const store = open();
  chmodSync(join(directory, "capabilities.sqlite"), 0o644);
  store.db.close();
  const again = new CapabilityStore(directory);
  expect(statSync(join(directory, "capabilities.sqlite")).mode & 0o777).toBe(0o600);
  const chat = new ChatStore(directory);
  const turn = chat.begin("day14-cap", "聊天还在");
  chat.complete(turn.id, turn.attempt, "回复", "demo", {});
  const skill = again.create({ kind: "skill", name: "周报", summary: "把一周收成一段文字" });
  expect(skill).toMatchObject({ kind: "skill", enabled: true, locator: "", consentedAt: null });
  expect(chat.history()[0]?.content).toBe("聊天还在");
  expect(readdirSync(directory).some((name) => name.startsWith("capabilities.sqlite"))).toBe(true);
  chat.db.close();
  again.db.close();
});

it("requires consent the first time an MCP is enabled and never starts it", () => {
  const store = open();
  const created = store.create({
    kind: "mcp",
    name: "日历",
    summary: "只登记日历",
    locator: "https://example.com/mcp",
    enabled: true,
    consent: true,
  });
  expect(created).toMatchObject({ enabled: false, consentedAt: null, locator: "https://example.com/mcp" });
  expect(() => store.apply(created.id, { action: "enable" })).toThrow(MCP_CONSENT_ERROR);
  expect(store.get(created.id)?.enabled).toBe(false);
  const enabled = store.apply(created.id, { action: "enable", consent: true });
  expect(enabled).toMatchObject({ enabled: true });
  if (!("enabled" in enabled) || enabled.consentedAt === null) throw new Error("missing consent");
  store.apply(created.id, { action: "disable" });
  const again = store.apply(created.id, { action: "enable" });
  expect(again).toMatchObject({ enabled: true, consentedAt: enabled.consentedAt });
  expect(store.apply(created.id, { action: "delete" })).toEqual({ deleted: true });
  expect(store.list()).toEqual([]);
  const source = readFileSync(new URL("./capabilities.ts", import.meta.url), "utf8");
  expect(source).not.toMatch(/node:child_process|\bspawn\(|\bexecFile\(|\bfetch\(/);
  store.db.close();
});
