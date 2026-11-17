import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import { POST as act } from "@/app/api/capabilities/[id]/route";
import { GET, POST } from "@/app/api/capabilities/route";
import { closeCapabilityStore } from "./capabilities";

let directory = "";

function setup(password = "") {
  closeCapabilityStore();
  if (directory) rmSync(directory, { recursive: true, force: true });
  directory = mkdtempSync(join(tmpdir(), "opendot-capabilities-api-"));
  vi.stubEnv("DATA_DIR", directory);
  vi.stubEnv("OPENDOT_PASSWORD", password);
  vi.stubEnv("NODE_ENV", "test");
}

afterAll(() => {
  closeCapabilityStore();
  if (directory) rmSync(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

function post(body: unknown, origin = "http://localhost") {
  return POST(
    new Request("http://localhost/api/capabilities", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(origin ? { origin } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
}

function update(id: string, body: unknown) {
  return act(
    new Request(`http://localhost/api/capabilities/${id}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

it("requires login, consent for the first MCP enable, and does not touch chat", async () => {
  setup("local-test-password");
  expect((await GET(new Request("http://localhost/api/capabilities"))).status).toBe(401);
  setup();
  expect((await post({ kind: "mcp", name: "日历", summary: "只登记", locator: "https://example.com/mcp" }, "")).status).toBe(403);
  const created = await post({ kind: "mcp", name: "日历", summary: "只登记", locator: "https://example.com/mcp" });
  expect(created.status).toBe(201);
  const mcp = await created.json();
  expect(mcp).toMatchObject({ enabled: false, consentedAt: null });
  expect(JSON.stringify(mcp)).not.toContain("child_process");
  expect((await update(mcp.id, { action: "enable" })).status).toBe(400);
  const enabled = await update(mcp.id, { action: "enable", consent: true });
  expect(enabled.status).toBe(200);
  expect(await enabled.json()).toMatchObject({ enabled: true });
  const skill = await post({ kind: "skill", name: "周报", summary: "收成一段文字" });
  expect(await skill.json()).toMatchObject({ kind: "skill", enabled: true, locator: "" });
  expect((await post({ kind: "plugin", name: "插件", summary: "不行" })).status).toBe(400);
  const names = readdirSync(directory);
  expect(names.some((name) => name.startsWith("capabilities.sqlite"))).toBe(true);
  expect(names.some((name) => name.startsWith("opendot"))).toBe(false);
});
