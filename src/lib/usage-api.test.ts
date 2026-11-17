import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import { GET } from "@/app/api/usage/route";
import { createSession } from "./auth";
import { ChatStore } from "./chat-store";

let directory = "";

function setup(password = "") {
  if (directory) rmSync(directory, { recursive: true, force: true });
  directory = mkdtempSync(join(tmpdir(), "opendot-usage-api-"));
  vi.stubEnv("DATA_DIR", directory);
  vi.stubEnv("OPENDOT_PASSWORD", password);
  vi.stubEnv("NODE_ENV", "test");
}

afterAll(() => {
  if (directory) rmSync(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

it("requires login and exports recorded usage as csv without the message text", async () => {
  setup("local-test-password");
  expect((await GET(new Request("http://localhost/api/usage"))).status).toBe(401);
  const token = createSession();
  const chat = new ChatStore(directory);
  const turn = chat.begin("day14-api", "这句不该出现在表格里");
  chat.complete(turn.id, turn.attempt, "回复也不该出现", "unit-model", {
    prompt_tokens: 5,
    completion_tokens: 7,
  });
  chat.db.close();
  const json = await GET(
    new Request("http://localhost/api/usage", { headers: { cookie: `opendot_session=${token}` } }),
  );
  expect(json.headers.get("cache-control")).toBe("no-store");
  expect(await json.json()).toMatchObject({
    totals: { turns: 1, promptTokens: 5, completionTokens: 7 },
    rows: [expect.objectContaining({ id: "day14-api", model: "unit-model" })],
  });
  const csv = await GET(
    new Request("http://localhost/api/usage?format=csv", { headers: { cookie: `opendot_session=${token}` } }),
  );
  expect(csv.headers.get("content-type")).toContain("text/csv");
  expect(csv.headers.get("content-disposition")).toContain("opendot-usage.csv");
  const text = await csv.text();
  expect(text).toContain("unit-model,5,7,12,day14-api");
  expect(text).not.toContain("这句不该出现在表格里");
  expect(text).not.toContain("回复也不该出现");
  const again = new ChatStore(directory);
  expect(again.history()[0]).toMatchObject({ content: "这句不该出现在表格里", promptTokens: 5, completionTokens: 7 });
  again.db.close();
});
