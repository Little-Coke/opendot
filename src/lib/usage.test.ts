import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { ChatStore } from "./chat-store";
import { readUsage } from "./usage";
import { USAGE_EMPTY, usageCsv } from "./usage-profile";

let directory = "";

afterEach(() => {
  if (directory) rmSync(directory, { recursive: true, force: true });
  directory = "";
});

it("exports only completed turns that already have token counts", () => {
  directory = mkdtempSync(join(tmpdir(), "opendot-usage-"));
  expect(readUsage(directory).emptyMessage).toBe(USAGE_EMPTY);
  const chat = new ChatStore(directory);
  const withUsage = chat.begin("day14-usage", "请问用量");
  chat.complete(withUsage.id, withUsage.attempt, "这是回复", "demo-model", {
    prompt_tokens: 8,
    completion_tokens: 2,
  });
  const demo = chat.begin("day14-demo", "演示一句");
  chat.complete(demo.id, demo.attempt, "演示回复", "demo", {});
  const failed = chat.begin("day14-failed", "失败一句");
  chat.fail(failed.id, failed.attempt, "回复中断，请重试");
  chat.db.close();

  chmodSync(join(directory, "opendot.sqlite"), 0o640);
  const snapshot = readUsage(directory);
  expect(statSync(join(directory, "opendot.sqlite")).mode & 0o777).toBe(0o640);
  expect(snapshot.rows).toEqual([
    expect.objectContaining({
      id: "day14-usage",
      model: "demo-model",
      promptTokens: 8,
      completionTokens: 2,
    }),
  ]);
  expect(snapshot.totals).toEqual({ turns: 1, promptTokens: 8, completionTokens: 2 });
  const csv = usageCsv(snapshot.rows);
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  expect(csv).toContain("时间,模型,输入 tokens,输出 tokens,合计,回合编号");
  expect(csv).toContain("demo-model,8,2,10,day14-usage");
  expect(csv).not.toContain("请问用量");
  expect(csv).not.toContain("演示一句");

  const again = new ChatStore(directory);
  expect(again.history().map((turn) => turn.content)).toEqual(["请问用量", "演示一句", "失败一句"]);
  again.db.close();
});

it("escapes spreadsheet formulas and does not write the chat database from this module", () => {
  expect(usageCsv([
    {
      id: "turn=1",
      model: "=cmd",
      promptTokens: 1,
      completionTokens: 1,
      createdAt: new Date(2026, 10, 17, 9, 0, 0, 0).getTime(),
    },
  ])).toContain("'=cmd,1,1,2,turn=1");
  const source = readFileSync(new URL("./usage.ts", import.meta.url), "utf8");
  expect(source).not.toMatch(/\b(INSERT|UPDATE|DELETE|REPLACE)\b/);
});

