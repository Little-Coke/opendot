import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { ChatError } from "./chat-store";
import { USAGE_EMPTY, usageTotals, type UsageRow, type UsageTotals } from "./usage-profile";

export type UsageSnapshot = {
  rows: UsageRow[];
  totals: UsageTotals;
  emptyMessage: string;
};

type UsageQueryRow = {
  id: string;
  model: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  createdAt: number;
  status: string;
};

function mapRow(row: UsageQueryRow): UsageRow | undefined {
  if (row.status !== "complete" || typeof row.id !== "string" || !row.id.trim()) return undefined;
  const prompt = row.promptTokens === null ? null : Number(row.promptTokens);
  const completion = row.completionTokens === null ? null : Number(row.completionTokens);
  const promptOk = prompt === null || (Number.isSafeInteger(prompt) && prompt >= 0);
  const completionOk = completion === null || (Number.isSafeInteger(completion) && completion >= 0);
  if (!promptOk || !completionOk || (prompt === null && completion === null)) return undefined;
  const createdAt = Number(row.createdAt);
  if (!Number.isSafeInteger(createdAt)) return undefined;
  const model = typeof row.model === "string" ? row.model.trim() : "";
  return {
    id: row.id,
    model: model || "未记录模型",
    promptTokens: prompt ?? 0,
    completionTokens: completion ?? 0,
    createdAt,
  };
}

/** 只读取聊天库里已经记下的 Token。不建表，不更新，也不改对话怎么记账。 */
export function readUsage(directory = process.env.DATA_DIR || join(process.cwd(), "data")): UsageSnapshot {
  const databasePath = join(directory, "opendot.sqlite");
  if (!existsSync(databasePath)) {
    return { rows: [], totals: usageTotals([]), emptyMessage: USAGE_EMPTY };
  }
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(databasePath, { readOnly: true });
    const rows = db
      .prepare(
        `SELECT id, model, prompt_tokens AS promptTokens, completion_tokens AS completionTokens,
           created_at AS createdAt, status
         FROM turns
         WHERE status = 'complete'
         ORDER BY created_at ASC, rowid ASC`,
      )
      .all() as UsageQueryRow[];
    const mapped = rows.flatMap((row) => {
      const usage = mapRow(row);
      return usage ? [usage] : [];
    });
    const limited = mapped.slice(-5000);
    return {
      rows: limited,
      totals: usageTotals(limited),
      emptyMessage: limited.length ? "" : USAGE_EMPTY,
    };
  } catch (error) {
    if (error instanceof ChatError) throw error;
    throw new ChatError("暂时无法读取用量");
  } finally {
    db?.close();
  }
}
