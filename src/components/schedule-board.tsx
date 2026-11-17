"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PageBody } from "@/components/shell";
import {
  ACTION_MAX,
  CRON_MAX,
  PHRASE_MAX,
  SCHEDULE_APPROVAL_EMPTY,
  SCHEDULE_APPROVAL_NOTE,
  SCHEDULE_DESCRIPTION,
  SCHEDULE_EMPTY,
  SIDE_EFFECT_RULE,
  describeRule,
  formatTimestamp,
  parseScheduleInput,
  type Schedule,
} from "@/lib/schedule-profile";
import type { ApprovalRequest } from "@/lib/inbox";

type Snapshot = {
  schedules: Schedule[];
  approvals: ApprovalRequest[];
  approvalMessage: string;
  recorded: { outcome: "reminder" | "approval" }[];
};

const modes = [
  { id: "phrase", label: "一句话" },
  { id: "cron", label: "cron" },
  { id: "interval", label: "固定间隔" },
  { id: "once", label: "单次" },
] as const;

type Mode = (typeof modes)[number]["id"];

export function ScheduleBoard() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [mode, setMode] = useState<Mode>("phrase");
  const [phrase, setPhrase] = useState("");
  const [cron, setCron] = useState("0 9 * * 1-5");
  const [every, setEvery] = useState("30");
  const [unit, setUnit] = useState<"minute" | "hour" | "day">("minute");
  const [runAt, setRunAt] = useState("");
  const [action, setAction] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  async function load(check: false | "open" | "manual") {
    setError("");
    const response = await fetch(check ? "/api/schedules/tick" : "/api/schedules", {
      method: check ? "POST" : "GET",
      cache: "no-store",
      headers: check ? { "content-type": "application/json" } : undefined,
      body: check ? "{}" : undefined,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "读取定时任务失败");
    const rawRecorded: unknown[] = Array.isArray(result.recorded) ? result.recorded : [];
    const recorded: Snapshot["recorded"] = rawRecorded.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const outcome = (item as { outcome?: unknown }).outcome;
      if (outcome !== "approval" && outcome !== "reminder") return [];
      return [{ outcome }];
    });
    const next: Snapshot = {
      schedules: Array.isArray(result.schedules) ? (result.schedules as Schedule[]) : [],
      approvals: Array.isArray(result.approvals) ? (result.approvals as ApprovalRequest[]) : [],
      approvalMessage: typeof result.approvalMessage === "string" ? result.approvalMessage : SCHEDULE_APPROVAL_NOTE,
      recorded,
    };
    setSnapshot(next);
    if (check) {
      const approvals = next.recorded.filter((item) => item.outcome === "approval").length;
      const reminders = next.recorded.filter((item) => item.outcome === "reminder").length;
      if (approvals || reminders) {
        const parts = [];
        if (approvals) parts.push(`已把 ${approvals} 条到点的副作用记成待批准，没有直接执行。`);
        if (reminders) parts.push(`已记下 ${reminders} 条到点的提醒，没有外发。`);
        setNotice(parts.join(""));
      } else if (check === "manual") {
        setNotice("没有到期的任务。");
      }
    }
  }

  useEffect(() => {
    void load("open").catch((failure: unknown) => {
      setError(failure instanceof Error ? failure.message : "无法连接服务端");
    });
  }, []);

  function payload() {
    if (mode === "phrase") return { phrase };
    const label = name.trim() ? name : undefined;
    if (mode === "cron") return { kind: "cron", cron, action, phrase: label };
    if (mode === "interval") return { kind: "interval", every: Number(every), unit, action, phrase: label };
    return { kind: "once", runAt: runAt.replace("T", " "), action, phrase: label };
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    const parsed = parseScheduleInput(payload());
    if (!parsed.ok) {
      setNotice("");
      setError(parsed.error);
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/schedules", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload()),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "创建失败");
      setPhrase("");
      setAction("");
      setName("");
      setRunAt("");
      setNotice(
        result.sideEffect
          ? "已记下。这条有副作用，到点后会变成待批准，不会直接执行。"
          : "已记下。到点前不会执行，到点后只记一条提醒。",
      );
      await load(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "创建失败，请重试");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function update(id: string, actionName: "enable" | "disable" | "delete") {
    if (actionName === "delete" && !window.confirm("删除这个定时任务？已经记下的待批准还会留在收件箱。")) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/schedules/${id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: actionName }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "操作失败");
      await load(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "操作失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageBody title="定时任务">
      <Link className="mb-4 inline-block text-sm text-muted" href="/settings">
        ← 设置
      </Link>
      <p className="page-description">{SCHEDULE_DESCRIPTION}</p>
      <p className="mt-2 text-sm leading-6 text-muted">{SIDE_EFFECT_RULE}</p>
      <p className="mt-2 text-sm leading-6 text-muted">
        没有后台进程。打开这一页或点「检查到期」时，才会处理已经到点的任务。
      </p>
      {notice ? (
        <p className="mt-3 text-sm text-accent" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="mt-3 text-sm text-red-600" role="alert">
          {error}{" "}
          {!snapshot ? (
            <button className="underline" type="button" onClick={() => void load("open").catch(() => setError("无法连接服务端"))}>
              重试
            </button>
          ) : null}
        </p>
      ) : null}
      <form className="creation-form" onSubmit={(event) => void create(event)}>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="创建方式">
          {modes.map((item) => (
            <label key={item.id} className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 text-sm">
              <input
                type="radio"
                name="schedule-mode"
                value={item.id}
                checked={mode === item.id}
                onChange={() => {
                  setMode(item.id);
                  setError("");
                }}
              />
              {item.label}
            </label>
          ))}
        </div>
        {mode === "phrase" ? (
          <label className="mt-4 block text-sm">
            一句话
            <input
              className="field mt-2"
              value={phrase}
              maxLength={PHRASE_MAX}
              placeholder="例如：每天下午3点提醒我喝水"
              onChange={(event) => setPhrase(event.target.value)}
            />
          </label>
        ) : (
          <div className="mt-4 space-y-4">
            {mode === "cron" ? (
              <label className="block text-sm">
                cron
                <input
                  className="field mt-2"
                  value={cron}
                  maxLength={CRON_MAX}
                  placeholder="分 时 日 月 周"
                  onChange={(event) => setCron(event.target.value)}
                />
              </label>
            ) : null}
            {mode === "interval" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm">
                  间隔
                  <input
                    className="field mt-2"
                    inputMode="numeric"
                    value={every}
                    onChange={(event) => setEvery(event.target.value)}
                  />
                </label>
                <label className="block text-sm">
                  单位
                  <select className="field mt-2" value={unit} onChange={(event) => setUnit(event.target.value as typeof unit)}>
                    <option value="minute">分钟</option>
                    <option value="hour">小时</option>
                    <option value="day">天</option>
                  </select>
                </label>
              </div>
            ) : null}
            {mode === "once" ? (
              <label className="block text-sm">
                时间
                <input
                  className="field mt-2"
                  type="datetime-local"
                  value={runAt}
                  onChange={(event) => setRunAt(event.target.value)}
                />
              </label>
            ) : null}
            <label className="block text-sm">
              名称
              <input
                className="field mt-2"
                value={name}
                maxLength={PHRASE_MAX}
                placeholder="可选。不填就用要做的事"
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="block text-sm">
              要做的事
              <input
                className="field mt-2"
                value={action}
                maxLength={ACTION_MAX}
                placeholder="例如：检查收件箱"
                onChange={(event) => setAction(event.target.value)}
              />
            </label>
          </div>
        )}
        <button className="primary-button mt-4" type="submit" disabled={busy}>
          {busy ? "正在保存…" : "创建定时任务"}
        </button>
      </form>
      <div className="mt-6">
        <button className="secondary-button" type="button" disabled={busy} onClick={() => void load("manual").catch((failure: unknown) => {
          setError(failure instanceof Error ? failure.message : "无法连接服务端");
        })}>
          检查到期
        </button>
      </div>
      {!snapshot && !error ? <p className="mt-4 text-sm text-muted">正在读取定时任务…</p> : null}
      {snapshot && snapshot.schedules.length === 0 ? (
        <p className="mt-4 max-w-xl text-sm leading-6 text-muted">{SCHEDULE_EMPTY}</p>
      ) : null}
      {snapshot && snapshot.schedules.length > 0 ? (
        <ul className="mt-4 space-y-3">
          {snapshot.schedules.map((item) => (
            <li key={item.id} className="card min-w-0 p-4">
              <div className="flex items-start justify-between gap-3">
                <h2 className="break-words font-medium">{item.phrase}</h2>
                <span className="shrink-0 rounded-full bg-soft px-2 py-0.5 text-xs text-muted">
                  {item.enabled ? "启用" : item.kind === "once" && item.lastOutcome ? "已到点" : "已停用"}
                </span>
              </div>
              <p className="mt-2 break-words text-sm">{describeRule(item)}</p>
              <p className="mt-1 text-sm text-muted">要做的事：{item.action}</p>
              <p className="mt-1 text-sm text-muted">{item.sideEffect ? "到点改成待批准" : "到点只记提醒"}</p>
              <p className="mt-1 text-sm text-muted">下次：{item.enabled ? formatTimestamp(item.nextRunAt) : "不再自动到点"}</p>
              <p className="mt-1 text-sm text-muted">
                {item.lastOutcome === "approval"
                  ? "最近一次已记成待批准"
                  : item.lastOutcome === "reminder"
                    ? "最近一次已记下提醒"
                    : "还没有到点"}
              </p>
              <div className="mt-3 flex flex-wrap gap-3">
                {item.enabled ? (
                  <button className="secondary-button" type="button" disabled={busy} onClick={() => void update(item.id, "disable")}>
                    停用
                  </button>
                ) : item.kind === "once" && item.lastOutcome ? null : (
                  <button className="secondary-button" type="button" disabled={busy} onClick={() => void update(item.id, "enable")}>
                    启用
                  </button>
                )}
                <button className="secondary-button" type="button" disabled={busy} onClick={() => void update(item.id, "delete")}>
                  删除
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <section className="mt-8" aria-labelledby="schedule-approvals">
        <h2 id="schedule-approvals" className="text-base font-medium">
          待批准
        </h2>
        <p className="mt-2 max-w-xl text-sm leading-6 text-muted">{snapshot?.approvalMessage || SCHEDULE_APPROVAL_NOTE}</p>
        {snapshot && snapshot.approvals.length === 0 ? (
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted">{SCHEDULE_APPROVAL_EMPTY}</p>
        ) : null}
        {snapshot && snapshot.approvals.length > 0 ? (
          <ul className="mt-3 space-y-3">
            {snapshot.approvals.map((item) => (
              <li key={item.id} className="card min-w-0 p-4">
                <h3 className="break-words font-medium">{item.title}</h3>
                <p className="mt-2 break-words text-sm">{item.exact}</p>
                <p className="mt-2 text-sm text-muted">精确内容先留在这里。审批卡片还没接入，不能批准或拒绝。</p>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </PageBody>
  );
}
