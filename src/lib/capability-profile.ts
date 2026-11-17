export const CAPABILITY_LIMIT = 100;
export const NAME_MAX = 40;
export const SUMMARY_MAX = 200;
export const LOCATOR_MAX = 200;

export const CAPABILITY_KINDS = ["mcp", "skill"] as const;
export type CapabilityKind = (typeof CAPABILITY_KINDS)[number];

export const CAPABILITY_DESCRIPTION =
  "只登记 MCP 和技能，不会启动宿主机上的进程，也不会去连接这些地址。";

export const CAPABILITY_EMPTY = "还没有登记 MCP 或技能。";

export const MCP_CONSENT_LABEL = "我同意启用这个 MCP。这只是登记，不会启动宿主机进程。";

export const MCP_CONSENT_ERROR =
  "首次启用这个 MCP 需要你的同意。同意只表示允许登记，不会启动宿主机进程。";

const CONTROL = /[\u0000-\u001f\u007f\u2028\u2029]/;

export type CapabilityDraft = {
  kind: CapabilityKind;
  name: string;
  summary: string;
  locator: string;
};

export type Capability = CapabilityDraft & {
  id: string;
  enabled: boolean;
  consentedAt: number | null;
  createdAt: number;
  updatedAt: number;
};

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function isCapabilityKind(value: string): value is CapabilityKind {
  return (CAPABILITY_KINDS as readonly string[]).includes(value);
}

export function isCapabilityId(value: string) {
  return /^cap_[a-f0-9]{16}$/.test(value);
}

export function parseCapabilityDraft(input: unknown): ParseResult<CapabilityDraft> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "能力资料格式不正确" };
  }
  const value = input as Record<string, unknown>;
  if (typeof value.kind !== "string" || !isCapabilityKind(value.kind)) {
    return { ok: false, error: "只能登记 MCP 或技能" };
  }
  const name = readPlain(value.name, "名称", NAME_MAX);
  if (!name.ok) return name;
  const summary = readPlain(value.summary, "说明", SUMMARY_MAX);
  if (!summary.ok) return summary;
  if (value.kind === "skill") {
    return { ok: true, value: { kind: "skill", name: name.value, summary: summary.value, locator: "" } };
  }
  const locator = readPlain(value.locator, "地址或命令", LOCATOR_MAX);
  if (!locator.ok) return locator;
  return {
    ok: true,
    value: { kind: "mcp", name: name.value, summary: summary.value, locator: locator.value },
  };
}

export function parseCapabilityAction(
  input: unknown,
): ParseResult<{ action: "enable"; consent: boolean } | { action: "disable" } | { action: "delete" }> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "能力操作格式不正确" };
  }
  const value = input as Record<string, unknown>;
  if (value.action === "disable" || value.action === "delete") return { ok: true, value: { action: value.action } };
  if (value.action === "enable") {
    if (value.consent !== undefined && typeof value.consent !== "boolean") {
      return { ok: false, error: "同意格式不正确" };
    }
    return { ok: true, value: { action: "enable", consent: value.consent === true } };
  }
  return { ok: false, error: "无法识别的能力操作" };
}

function readPlain(value: unknown, label: string, max: number): ParseResult<string> {
  if (typeof value !== "string") return { ok: false, error: `${label}格式不正确` };
  const text = value.trim();
  if (!text) return { ok: false, error: `请填写${label}` };
  if (text.length > max) return { ok: false, error: `${label}请控制在 ${max} 个字以内` };
  if (CONTROL.test(text)) return { ok: false, error: `${label}不能包含换行或控制字符` };
  return { ok: true, value: text };
}
