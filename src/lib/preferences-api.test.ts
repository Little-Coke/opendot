import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import { GET, PUT } from "@/app/api/preferences/route";
import { createSession } from "./auth";
import { ChatStore } from "./chat-store";
import { closeDotStore, getDotStore } from "./dots";
import { closePreferenceStore } from "./preferences";

let directory = "";
const chatText = "接口保存资料时要留下的聊天";

function setup(password = "") {
  closePreferenceStore();
  closeDotStore();
  if (directory) rmSync(directory, { recursive: true, force: true });
  directory = mkdtempSync(join(tmpdir(), "opendot-preferences-api-"));
  vi.stubEnv("DATA_DIR", directory);
  vi.stubEnv("OPENDOT_PASSWORD", password);
  vi.stubEnv("NODE_ENV", "test");
}

afterAll(() => {
  closePreferenceStore();
  closeDotStore();
  if (directory) rmSync(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

function write(body: unknown, origin = "http://localhost", cookie = "") {
  return PUT(
    new Request("http://localhost/api/preferences", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        ...(origin ? { origin } : {}),
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
}

it("requires a login cookie once a password is configured", async () => {
  setup("local-test-password");
  expect((await GET(new Request("http://localhost/api/preferences"))).status).toBe(401);
  expect((await write({ displayName: "阿越" })).status).toBe(401);
  const token = createSession();
  const allowed = await GET(
    new Request("http://localhost/api/preferences", { headers: { cookie: `opendot_session=${token}` } }),
  );
  expect(allowed.status).toBe(200);
  expect(allowed.headers.get("cache-control")).toBe("no-store");
  expect(await allowed.json()).toMatchObject({
    displayName: "个人空间",
    avatar: "🙂",
    theme: "system",
    sendMode: "queue",
  });
});

it("saves profile, appearance, and the queue preference", async () => {
  setup();
  const created = await write({
    displayName: "阿越",
    avatar: "🌙",
    theme: "dark",
    palette: "plum",
    font: "mono",
    sendMode: "steer",
  });
  expect(created.status).toBe(200);
  expect(created.headers.get("cache-control")).toBe("no-store");
  const saved = await created.json();
  expect(saved).toEqual({
    displayName: "阿越",
    avatar: "🌙",
    theme: "dark",
    palette: "plum",
    font: "mono",
    sendMode: "steer",
  });
  expect(saved.apiKey).toBeUndefined();
  const again = await GET(new Request("http://localhost/api/preferences"));
  expect(await again.json()).toEqual(saved);
  const names = readdirSync(directory);
  expect(names.some((name) => name.startsWith("settings.sqlite"))).toBe(true);
  expect(names.some((name) => name.startsWith("opendot"))).toBe(false);
  expect(names.some((name) => name.startsWith("dots"))).toBe(false);
});

it("rejects a bad origin or avatar and leaves the saved profile", async () => {
  setup();
  expect((await write({ displayName: "阿越", avatar: "🌟" }, "")).status).toBe(403);
  expect((await write({ avatar: "不是表情" })).status).toBe(400);
  const saved = await write({ displayName: "阿越", avatar: "🌟", theme: "light", sendMode: "queue" });
  expect(saved.status).toBe(200);
  expect((await write({ theme: "rainbow" })).status).toBe(400);
  expect(await (await GET(new Request("http://localhost/api/preferences"))).json()).toMatchObject({
    displayName: "阿越",
    avatar: "🌟",
    theme: "light",
    sendMode: "queue",
  });
});

it("does not rename a dot or change chat text", async () => {
  setup();
  const dot = getDotStore().create({ name: "记录员", shape: "rounded", color: "#3b82f6", role: "" });
  const chat = new ChatStore(directory);
  const turn = chat.begin("day11-api", chatText);
  chat.complete(turn.id, turn.attempt, "聊天还在", "demo", {});
  const response = await write({ displayName: "小点", avatar: "😺" });
  expect(response.status).toBe(200);
  expect(getDotStore().get(dot.id)?.name).toBe("记录员");
  expect(chat.history()[0]?.content).toBe(chatText);
  chat.db.close();
});
