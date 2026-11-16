import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { GET } from "@/app/api/inbox/route";
import { GET as listGoals, POST as createGoal } from "@/app/api/work/route";
import { POST as act } from "@/app/api/work/[id]/route";
import { DEVICE_READ_LIMIT } from "./inbox";
import { createSession } from "./auth";
import { closeWorkStore } from "./work";
import { filterGoals, type WorkGoal } from "./work-profile";

let directory: string;

beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), "opendot-inbox-api-"));
  vi.stubEnv("DATA_DIR", directory);
  vi.stubEnv("OPENDOT_PASSWORD", "");
  vi.stubEnv("OPENAI_API_KEY", "test-provider-credential");
  vi.stubEnv("OPENAI_MODEL", "unit-model");
  vi.stubEnv("OPENAI_BASE_URL", "https://example.com/v1");
});

afterAll(() => {
  closeWorkStore();
  rmSync(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const valid = {
  goal: "整理本周会议纪要",
  criteria: "纪要已写好",
  workspace: "个人",
  nextStep: "先列出要整理的会议",
};

function create(extra: Record<string, unknown> = {}) {
  return createGoal(
    new Request("http://localhost/api/work", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({ ...valid, ...extra }),
    }),
  );
}

function post(id: string, body: unknown, origin = "http://localhost") {
  return act(
    new Request(`http://localhost/api/work/${id}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(origin ? { origin } : {}),
      },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

function readInbox(cookie?: string) {
  return GET(
    new Request("http://localhost/api/inbox", {
      headers: cookie ? { cookie } : undefined,
    }),
  );
}

it("requires a login cookie before reading the inbox", async () => {
  vi.stubEnv("OPENDOT_PASSWORD", "local-test-password");
  try {
    expect((await readInbox()).status).toBe(401);
    const token = createSession();
    const allowed = await readInbox(`opendot_session=${token}`);
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toMatchObject({ count: 0, approvals: [] });
  } finally {
    vi.stubEnv("OPENDOT_PASSWORD", "");
  }
});

it("returns device and input waits, then drops them after they are handled", async () => {
  const device = await (await create({ goal: "导出照片", requiresDevice: true })).json();
  const plain = await (await create({ goal: "确认标题" })).json();
  const active = await (await create({ goal: "仍在进行", requiresDevice: true })).json();
  await post(device.id, { action: "start" });
  await post(plain.id, { action: "start" });
  await post(active.id, { action: "start" });
  expect((await post(plain.id, { action: "wait", kind: "device", note: "读取相册" })).status).toBe(400);
  expect((await post(device.id, { action: "wait", kind: "approval", note: "发出去" })).status).toBe(400);

  const waited = await post(device.id, { action: "wait", kind: "device", note: "读取这一张照片" });
  expect(waited.status).toBe(200);
  await post(plain.id, { action: "wait", kind: "input", note: "请确认标题" });

  const response = await readInbox();
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body = await response.json();
  const listed = await listGoals(new Request("http://localhost/api/work"));
  const goals = (await listed.json()).goals as WorkGoal[];
  expect(body.items.map((item: { goalId: string }) => item.goalId).sort()).toEqual(
    filterGoals(goals, "needs_you").map((goal) => goal.id).sort(),
  );
  expect(body.count).toBe(2);
  expect(body.approvals).toEqual([]);
  expect(body.approvalMessage).toContain("不能批准或拒绝");
  expect(body.items.find((item: { goalId: string }) => item.goalId === device.id)).toMatchObject({
    kind: "device",
    limit: DEVICE_READ_LIMIT,
    href: `/work/${device.id}`,
    note: "读取这一张照片",
  });
  expect(body.items.find((item: { goalId: string }) => item.goalId === plain.id).kind).toBe("input");
  expect(body.items.some((item: { goalId: string }) => item.goalId === active.id)).toBe(false);
  expect(JSON.stringify(body)).not.toContain("test-provider-credential");

  const blocked = await post(device.id, { action: "resolve", note: "读了一张照片" }, "https://evil.example");
  expect(blocked.status).toBe(403);
  expect((await (await readInbox()).json()).count).toBe(2);

  const resolved = await post(device.id, { action: "resolve", note: "从手机读取了这一张照片" });
  expect(resolved.status).toBe(200);
  const after = await resolved.json();
  expect(after.goal).toMatchObject({ status: "active", attention: null });
  expect(after.evidence.at(-1)).toMatchObject({ kind: "device", note: "从手机读取了这一张照片" });
  const remaining = await (await readInbox()).json();
  expect(remaining.count).toBe(1);
  expect(remaining.items.map((item: { goalId: string }) => item.goalId)).toEqual([plain.id]);
});
