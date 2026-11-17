"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PageBody } from "@/components/shell";
import { refreshInboxCount } from "@/lib/inbox-client";
import {
  APPROVAL_EMPTY_MESSAGE,
  DEVICE_READ_LIMIT,
  attentionLabel,
  type ApprovalRequest,
  type InboxItem,
  type InboxSnapshot,
} from "@/lib/inbox";
import { EVIDENCE_MAX } from "@/lib/work-profile";

const emptyCopy = {
  device: "暂时没有等待设备的委托。执行中的委托可以在详情里交给这里。",
  input: "暂时没有等待输入的委托。执行中的委托可以在详情里交给这里。",
} as const;

export function InboxBoard() {
  const [snapshot, setSnapshot] = useState<InboxSnapshot | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState("");
  const submitting = useRef(false);

  async function load() {
    setError("");
    try {
      const response = await fetch("/api/inbox", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "读取收件箱失败");
      const items = Array.isArray(result.items) ? (result.items as InboxItem[]) : [];
      const approvals = Array.isArray(result.approvals) ? (result.approvals as ApprovalRequest[]) : [];
      setSnapshot({
        items,
        count: typeof result.count === "number" ? result.count : items.length,
        approvals,
        approvalMessage:
          typeof result.approvalMessage === "string" ? result.approvalMessage : APPROVAL_EMPTY_MESSAGE,
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "无法连接服务端");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function resolve(item: InboxItem) {
    if (submitting.current) return;
    const text = (notes[item.id] ?? "").trim();
    if (!text) {
      setNotice("");
      setError(item.kind === "device" ? "请填写这一次读取了什么" : "请填写你的输入");
      return;
    }
    submitting.current = true;
    setBusyId(item.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/work/${item.goalId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resolve", note: text }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "处理失败");
      setNotes((current) => ({ ...current, [item.id]: "" }));
      setNotice(item.kind === "device" ? "已记下这一次读取。" : "已提交输入。");
      await load();
      await refreshInboxCount();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "处理失败，请重试");
    } finally {
      submitting.current = false;
      setBusyId("");
    }
  }

  const devices = snapshot?.items.filter((item) => item.kind === "device") ?? [];
  const inputs = snapshot?.items.filter((item) => item.kind === "input") ?? [];

  return (
    <PageBody title="需要你处理">
      <p className="page-description">
        等待设备、等待输入和待批准放在一起。这里的委托和「我的工作」里筛选「需要你处理」是同一批。
      </p>
      {snapshot ? (
        <p className="mt-3 text-sm text-muted" aria-live="polite">
          未处理 {snapshot.count} 项
        </p>
      ) : null}
      {notice ? (
        <p className="mt-3 text-sm text-accent" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="mt-3 break-words text-sm text-red-600" role="alert">
          {error}{" "}
          {!snapshot ? (
            <button className="underline" type="button" onClick={() => void load()}>
              重试
            </button>
          ) : null}
        </p>
      ) : null}
      {!snapshot && !error ? <p className="mt-4 text-sm text-muted">正在读取收件箱…</p> : null}
      {snapshot ? (
        <div className="mt-6 space-y-8">
          <InboxGroup title="等待设备" empty={emptyCopy.device} items={devices}>
            {(item) => (
              <article key={item.id} className="card min-w-0 p-4">
                <InboxCard item={item} />
                <p className="mt-3 text-sm leading-6">{item.limit || DEVICE_READ_LIMIT}</p>
                <ResolveForm
                  item={item}
                  label="这一次读取了什么"
                  placeholder="例如：从已配对的手机读取了这一张照片"
                  button="记下这一次读取"
                  value={notes[item.id] ?? ""}
                  busy={busyId === item.id}
                  onChange={(value) => setNotes((current) => ({ ...current, [item.id]: value }))}
                  onSubmit={() => void resolve(item)}
                />
              </article>
            )}
          </InboxGroup>
          <InboxGroup title="等待输入" empty={emptyCopy.input} items={inputs}>
            {(item) => (
              <article key={item.id} className="card min-w-0 p-4">
                <InboxCard item={item} />
                <ResolveForm
                  item={item}
                  label="你的输入"
                  placeholder="写下要交给这次执行的内容"
                  button="提交输入"
                  value={notes[item.id] ?? ""}
                  busy={busyId === item.id}
                  onChange={(value) => setNotes((current) => ({ ...current, [item.id]: value }))}
                  onSubmit={() => void resolve(item)}
                />
              </article>
            )}
          </InboxGroup>
          <section aria-labelledby="approval-inbox">
            <h2 id="approval-inbox" className="text-base font-medium">
              待批准
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-muted">{snapshot.approvalMessage}</p>
            {snapshot.approvals.length > 0 ? (
              <>
                <p className="mt-2 text-sm leading-6 text-muted">
                  已有 {snapshot.approvals.length} 条待批准资料。审批操作还没接入，这里不能批准或拒绝。
                </p>
                <ul className="mt-3 space-y-3">
                  {snapshot.approvals.map((item) => (
                    <li key={item.id} className="card min-w-0 p-4">
                      <h3 className="break-words font-medium">{item.title}</h3>
                      <p className="mt-2 break-words text-sm">{item.exact}</p>
                      <p className="mt-2 text-sm leading-6 text-muted">
                        这是待批准的精确内容。审批卡片还没接入，不能批准或拒绝。
                      </p>
                      <Link className="mt-3 inline-block text-sm text-accent" href={item.href}>
                        查看记录
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        </div>
      ) : null}
    </PageBody>
  );
}

function InboxGroup({
  title,
  empty,
  items,
  children,
}: {
  title: string;
  empty: string;
  items: InboxItem[];
  children: (item: InboxItem) => ReactNode;
}) {
  return (
    <section aria-labelledby={`inbox-${title}`}>
      <h2 id={`inbox-${title}`} className="text-base font-medium">
        {title}
        <span className="ml-2 text-xs font-normal text-muted">{items.length} 项</span>
      </h2>
      {items.length === 0 ? <p className="mt-2 text-sm leading-6 text-muted">{empty}</p> : null}
      {items.length > 0 ? <div className="mt-3 space-y-3">{items.map((item) => children(item))}</div> : null}
    </section>
  );
}

function InboxCard({ item }: { item: InboxItem }) {
  return (
    <>
      <div className="flex items-start gap-2">
        <h3 className="min-w-0 flex-1 break-words font-medium">{item.title}</h3>
        <span className="shrink-0 rounded-full bg-soft px-2 py-0.5 text-xs text-muted">
          {attentionLabel(item.kind)}
        </span>
      </div>
      <p className="mt-2 break-words text-xs text-muted">工作区：{item.workspace}</p>
      <p className="mt-2 break-words text-sm">{item.note}</p>
      <Link className="mt-3 inline-block text-sm text-accent" href={item.href}>
        查看任务与审批
      </Link>
    </>
  );
}

function ResolveForm({
  item,
  label,
  placeholder,
  button,
  value,
  busy,
  onChange,
  onSubmit,
}: {
  item: InboxItem;
  label: string;
  placeholder: string;
  button: string;
  value: string;
  busy: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <form
      className="mt-4 space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label className="block text-sm">
        {label}
        <input
          className="field mt-2"
          value={value}
          maxLength={EVIDENCE_MAX}
          autoComplete="off"
          placeholder={placeholder}
          aria-label={`${item.title}的${label}`}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <button className="secondary-button" type="submit" disabled={busy}>
        {busy ? "正在提交…" : button}
      </button>
    </form>
  );
}
