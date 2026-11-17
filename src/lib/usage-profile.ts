export const USAGE_DESCRIPTION =
  "这里只读取已经记在对话里的 Token 用量，可以导出 CSV。不会改对话怎么记账，也不会改模型和流式输出。";

export const USAGE_EMPTY =
  "还没有可导出的用量。和小点完成一轮并带回 Token 数量后，会出现在这里。演示模式如果没有用量，这一页会保持空白。";

export type UsageRow = {
  id: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  createdAt: number;
};

export type UsageTotals = {
  turns: number;
  promptTokens: number;
  completionTokens: number;
};

export function usageTotals(rows: UsageRow[]): UsageTotals {
  return rows.reduce(
    (totals, row) => ({
      turns: totals.turns + 1,
      promptTokens: totals.promptTokens + row.promptTokens,
      completionTokens: totals.completionTokens + row.completionTokens,
    }),
    { turns: 0, promptTokens: 0, completionTokens: 0 },
  );
}

export function formatUsageTime(ms: number) {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function usageCsv(rows: UsageRow[]) {
  const lines = [
    "时间,模型,输入 tokens,输出 tokens,合计,回合编号",
    ...rows.map((row) =>
      [
        formatUsageTime(row.createdAt),
        csvCell(row.model),
        row.promptTokens,
        row.completionTokens,
        row.promptTokens + row.completionTokens,
        csvCell(row.id),
      ].join(","),
    ),
  ];
  return `\uFEFF${lines.join("\n")}\n`;
}

function csvCell(value: string) {
  const guarded = /^[=+\-@]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(guarded)) return `"${guarded.replace(/"/g, '""')}"`;
  return guarded;
}
