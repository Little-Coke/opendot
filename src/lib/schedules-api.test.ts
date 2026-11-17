import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import { GET as readInbox } from "@/app/api/inbox/route";
import { POST as act } from "@/app/api/schedules/[id]/route";
import { GET, POST } from "@/app/api/schedules/route";
import { POST as tick } from "@/app/api/schedules/tick/route";
import { createSession } from "./auth";
import { closeScheduleStore, getScheduleStore } from "./schedules";
import { closeWorkStore } from "./work";

let directory = "";

function setup(password = "") {
  closeScheduleStore();
  closeWorkStore();
  if (directory) rmSync(directory, { recursive: true, force: true });
  directory = mkdtempSync(join(tmpdir(), "opendot-schedules-api-"));
  vi.stubEnv("DATA_DIR", directory);
  vi.stubEnv("OPENDOT_PASSWORD", password);
  vi.stubEnv("NODE_ENV", "test");
}

afterAll(() => {
  closeScheduleStore();
  closeWorkStore();
  if (directory) rmSync(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

function post(body: unknown, origin = "http://localhost", cookie = "") {
  return POST(
    new Request("http://localhost/api/schedules", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(origin ? { origin } : {}),
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
}

it("requires a login cookie before reading schedules", async () => {
  setup("local-test-password");
  expect((await GET(new Request("http://localhost/api/schedules"))).status).toBe(401);
  const token = createSession();
  const allowed = await GET(
    new Request("http://localhost/api/schedules", { headers: { cookie: `opendot_session=${token}` } }),
  );
  expect(allowed.status).toBe(200);
  expect(await allowed.json()).toMatchObject({ schedules: [], approvals: [] });
});

it("creates a sentence schedule and records a due side effect for the inbox", async () => {
  setup();
  expect((await post({ phrase: "明天下午5点发送周报" }, "")).status).toBe(403);
  const created = await post({ phrase: "每天下午3点提醒我喝水" });
  expect(created.status).toBe(201);
  const schedule = await created.json();
  expect(schedule.sideEffect).toBe(false);
  expect(schedule.cron).toBe("0 15 * * *");
  const sideEffect = await post({ phrase: "2026-12-01 09:00 删除草稿" });
  expect(sideEffect.status).toBe(201);
  const due = await sideEffect.json();
  getScheduleStore().db.prepare("UPDATE schedules SET next_run_at = ? WHERE id = ?").run(1, due.id);
  const checked = await tick(
    new Request("http://localhost/api/schedules/tick", {
      method: "POST",
      headers: { origin: "http://localhost" },
    }),
  );
  expect(checked.status).toBe(200);
  const body = await checked.json();
  expect(body.recorded).toEqual([expect.objectContaining({ scheduleId: due.id, outcome: "approval" })]);
  expect(body.approvals[0]).toMatchObject({ exact: "删除草稿", href: "/schedules", kind: "approval" });
  expect(body.approvalMessage).toContain("不能批准或拒绝");
  expect(JSON.stringify(body)).not.toContain("approve");
  const inbox = await (await readInbox(new Request("http://localhost/api/inbox"))).json();
  expect(inbox.count).toBe(0);
  expect(inbox.items).toEqual([]);
  expect(inbox.approvals).toEqual(body.approvals);
  expect(inbox.approvalMessage).toContain("不能批准或拒绝");
  const names = readdirSync(directory);
  expect(names.some((name) => name.startsWith("schedules.sqlite"))).toBe(true);
  expect(names.some((name) => name.startsWith("opendot"))).toBe(false);
  const removed = await act(
    new Request(`http://localhost/api/schedules/${due.id}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({ action: "delete" }),
    }),
    { params: Promise.resolve({ id: due.id }) },
  );
  expect(removed.status).toBe(200);
  expect((await (await readInbox(new Request("http://localhost/api/inbox"))).json()).approvals).toHaveLength(1);
});
