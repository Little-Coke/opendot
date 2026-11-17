"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageBody } from "@/components/shell";
import { USAGE_DESCRIPTION, USAGE_EMPTY, formatUsageTime, type UsageRow, type UsageTotals } from "@/lib/usage-profile";

type Snapshot = {
  rows: UsageRow[];
  totals: UsageTotals;
  emptyMessage: string;
};

export function UsageBoard() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");

  async function load() {
    setError("");
    try {
      const response = await fetch("/api/usage", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "读取用量失败");
      setSnapshot({
        rows: Array.isArray(result.rows) ? result.rows : [],
        totals: result.totals ?? { turns: 0, promptTokens: 0, completionTokens: 0 },
        emptyMessage: typeof result.emptyMessage === "string" ? result.emptyMessage : USAGE_EMPTY,
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "无法连接服务端");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const rows = snapshot ? [...snapshot.rows].reverse() : [];

  return (
    <PageBody title="用量">
      <Link className="mb-4 inline-block text-sm text-muted" href="/settings">
        ← 设置
      </Link>
      <p className="page-description">{USAGE_DESCRIPTION}</p>
      {error ? (
        <p className="mt-3 text-sm text-red-600" role="alert">
          {error}{" "}
          <button className="underline" type="button" onClick={() => void load()}>
            重试
          </button>
        </p>
      ) : null}
      {!snapshot && !error ? <p className="mt-4 text-sm text-muted">正在读取用量…</p> : null}
      {snapshot ? (
        <>
          <p className="mt-4 text-sm text-muted">
            {snapshot.totals.turns} 轮 · 输入 {snapshot.totals.promptTokens} · 输出 {snapshot.totals.completionTokens}
          </p>
          <a className="primary-button mt-4" href="/api/usage?format=csv">
            导出 CSV
          </a>
          {rows.length === 0 ? <p className="mt-4 max-w-xl text-sm leading-6 text-muted">{snapshot.emptyMessage || USAGE_EMPTY}</p> : null}
          {rows.length > 0 ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="text-muted">
                  <tr>
                    <th className="py-2 pr-3 font-medium">时间</th>
                    <th className="py-2 pr-3 font-medium">模型</th>
                    <th className="py-2 pr-3 font-medium">输入</th>
                    <th className="py-2 pr-3 font-medium">输出</th>
                    <th className="py-2 pr-3 font-medium">合计</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="border-t border-line">
                      <td className="py-2 pr-3">{formatUsageTime(row.createdAt)}</td>
                      <td className="py-2 pr-3">{row.model}</td>
                      <td className="py-2 pr-3">{row.promptTokens}</td>
                      <td className="py-2 pr-3">{row.completionTokens}</td>
                      <td className="py-2 pr-3">{row.promptTokens + row.completionTokens}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      ) : null}
    </PageBody>
  );
}
