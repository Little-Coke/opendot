import { matchesWorkFilter, type AttentionKind, type WorkGoal } from "./work-profile";

/** 设备类卡片上的限制。只说明这一次读取，不提供扫描目录或写入。 */
export const DEVICE_READ_LIMIT = "只对这一次读取有效，不能扫描目录或写入。";

export const APPROVAL_EMPTY_MESSAGE =
  "审批卡片还没接入。待批准的写入、发送、删除和成稿会在审批功能交付后出现在这里。现在不能批准或拒绝。";

/**
 * 第 8 天审批卡片还没做。结构先留着，收件箱不根据它渲染批准或拒绝按钮。
 * 批准只对 exact 这段精确内容有效，改一个字就不再是同一次批准。
 */
export type ApprovalRequest = {
  id: string;
  goalId: string;
  kind: "approval";
  title: string;
  exact: string;
  href: string;
};

export type InboxItem = {
  id: string;
  goalId: string;
  runId: string | null;
  kind: AttentionKind;
  title: string;
  note: string;
  workspace: string;
  limit: string | null;
  href: string;
  updatedAt: number;
};

export type InboxSnapshot = {
  items: InboxItem[];
  count: number;
  approvals: ApprovalRequest[];
  approvalMessage: string;
};

export type InboxSource = {
  goal: WorkGoal;
  runId: string | null;
};

const KIND_LABELS = {
  device: "等待设备",
  input: "等待输入",
  approval: "待批准",
} as const;

export function attentionLabel(kind: AttentionKind | "approval") {
  return KIND_LABELS[kind];
}

/** 和「我的工作」里「需要你处理」用同一个筛选：只有 status 为 needs_you 的委托。 */
export function inboxKind(
  goal: Pick<WorkGoal, "status" | "attention" | "requiresDevice">,
): AttentionKind | null {
  if (!matchesWorkFilter(goal.status, "needs_you")) return null;
  if (goal.attention === "device" || goal.attention === "input") return goal.attention;
  return goal.requiresDevice ? "device" : "input";
}

export function buildInbox(sources: InboxSource[]): InboxSnapshot {
  const items = sources
    .filter((source) => inboxKind(source.goal))
    .slice()
    .sort((left, right) => {
      const byTime = right.goal.updatedAt - left.goal.updatedAt;
      if (byTime !== 0) return byTime;
      return right.goal.id.localeCompare(left.goal.id);
    })
    .flatMap((source) => {
      const kind = inboxKind(source.goal);
      if (!kind) return [];
      return [
        {
          id: source.goal.id,
          goalId: source.goal.id,
          runId: source.runId,
          kind,
          title: source.goal.goal,
          note: source.goal.attentionNote || source.goal.nextStep,
          workspace: source.goal.workspace,
          limit: kind === "device" ? DEVICE_READ_LIMIT : null,
          href: `/work/${source.goal.id}`,
          updatedAt: source.goal.updatedAt,
        },
      ];
    });
  return {
    items,
    count: items.length,
    approvals: [],
    approvalMessage: APPROVAL_EMPTY_MESSAGE,
  };
}

export function readInboxCount(body: unknown): number | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const count = (body as { count?: unknown }).count;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) return null;
  return count;
}
