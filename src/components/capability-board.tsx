"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PageBody } from "@/components/shell";
import {
  CAPABILITY_DESCRIPTION,
  CAPABILITY_EMPTY,
  LOCATOR_MAX,
  MCP_CONSENT_LABEL,
  NAME_MAX,
  SUMMARY_MAX,
  parseCapabilityDraft,
  type Capability,
  type CapabilityKind,
} from "@/lib/capability-profile";

export function CapabilityBoard() {
  const [items, setItems] = useState<Capability[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [kind, setKind] = useState<CapabilityKind>("mcp");
  const [name, setName] = useState("");
  const [summary, setSummary] = useState("");
  const [locator, setLocator] = useState("");
  const [consent, setConsent] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  async function load() {
    setError("");
    const response = await fetch("/api/capabilities", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "读取能力库失败");
    setItems(Array.isArray(result.capabilities) ? result.capabilities : []);
  }

  useEffect(() => {
    void load().catch((failure: unknown) => {
      setError(failure instanceof Error ? failure.message : "无法连接服务端");
    });
  }, []);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    const parsed = parseCapabilityDraft({ kind, name, summary, locator });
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
      const response = await fetch("/api/capabilities", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(parsed.value),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "登记失败");
      setName("");
      setSummary("");
      setLocator("");
      setNotice(result.kind === "mcp" ? "已登记这个 MCP。它现在是停用的，第一次启用需要你的同意。" : "已登记这项技能。没有启动任何进程。");
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "登记失败，请重试");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function update(item: Capability, action: "enable" | "disable" | "delete") {
    if (action === "enable" && item.kind === "mcp" && item.consentedAt === null && !consent[item.id]) {
      setNotice("");
      setError("首次启用这个 MCP 需要你的同意。同意只表示允许登记，不会启动宿主机进程。");
      return;
    }
    if (action === "delete" && !window.confirm(`删除「${item.name}」？这只去掉登记，不会去停止进程。`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/capabilities/${item.id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, consent: consent[item.id] === true }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "操作失败");
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "操作失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageBody title="能力库">
      <Link className="mb-4 inline-block text-sm text-muted" href="/settings">
        ← 设置
      </Link>
      <p className="page-description">{CAPABILITY_DESCRIPTION}</p>
      <p className="mt-2 text-sm leading-6 text-muted">MCP 第一次启用需要你同意。同意之后也只是记下已启用，不会去连接或拉起进程。</p>
      {notice ? (
        <p className="mt-3 text-sm text-accent" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="mt-3 text-sm text-red-600" role="alert">
          {error}{" "}
          {!items ? (
            <button className="underline" type="button" onClick={() => void load().catch(() => setError("无法连接服务端"))}>
              重试
            </button>
          ) : null}
        </p>
      ) : null}
      <form className="creation-form" onSubmit={(event) => void create(event)}>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="能力类型">
          {([
            ["mcp", "MCP"],
            ["skill", "技能"],
          ] as const).map(([id, label]) => (
            <label key={id} className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 text-sm">
              <input type="radio" name="capability-kind" value={id} checked={kind === id} onChange={() => setKind(id)} />
              {label}
            </label>
          ))}
        </div>
        <label className="mt-4 block text-sm">
          名称
          <input className="field mt-2" value={name} maxLength={NAME_MAX} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="mt-4 block text-sm">
          说明
          <input className="field mt-2" value={summary} maxLength={SUMMARY_MAX} onChange={(event) => setSummary(event.target.value)} />
        </label>
        {kind === "mcp" ? (
          <label className="mt-4 block text-sm">
            地址或命令
            <input
              className="field mt-2"
              value={locator}
              maxLength={LOCATOR_MAX}
              placeholder="只保存，不运行"
              onChange={(event) => setLocator(event.target.value)}
            />
          </label>
        ) : null}
        <button className="primary-button mt-4" type="submit" disabled={busy}>
          {busy ? "正在登记…" : "登记"}
        </button>
      </form>
      {!items && !error ? <p className="mt-4 text-sm text-muted">正在读取能力库…</p> : null}
      {items && items.length === 0 ? <p className="mt-4 text-sm leading-6 text-muted">{CAPABILITY_EMPTY}</p> : null}
      {items && items.length > 0 ? (
        <ul className="mt-4 space-y-3">
          {items.map((item) => (
            <li key={item.id} className="card min-w-0 p-4">
              <div className="flex items-start justify-between gap-3">
                <h2 className="break-words font-medium">{item.name}</h2>
                <span className="shrink-0 rounded-full bg-soft px-2 py-0.5 text-xs text-muted">
                  {item.kind === "mcp" ? "MCP" : "技能"} · {item.enabled ? "已启用" : "未启用"}
                </span>
              </div>
              <p className="mt-2 break-words text-sm">{item.summary}</p>
              {item.locator ? <p className="mt-2 break-words text-sm text-muted">{item.locator}</p> : null}
              {item.kind === "mcp" && item.consentedAt ? (
                <p className="mt-2 text-sm text-muted">已同意登记。启用不会启动宿主机进程。</p>
              ) : null}
              {item.kind === "mcp" && !item.enabled && item.consentedAt === null ? (
                <label className="mt-3 flex items-start gap-2 text-sm leading-6">
                  <input
                    className="mt-1"
                    type="checkbox"
                    checked={consent[item.id] === true}
                    onChange={(event) => setConsent((current) => ({ ...current, [item.id]: event.target.checked }))}
                  />
                  {MCP_CONSENT_LABEL}
                </label>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-3">
                {item.enabled ? (
                  <button className="secondary-button" type="button" disabled={busy} onClick={() => void update(item, "disable")}>
                    停用
                  </button>
                ) : (
                  <button className="secondary-button" type="button" disabled={busy} onClick={() => void update(item, "enable")}>
                    启用
                  </button>
                )}
                <button className="secondary-button" type="button" disabled={busy} onClick={() => void update(item, "delete")}>
                  删除
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </PageBody>
  );
}
