import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { ChatError } from "./chat-store";
import type { ApprovalRequest } from "./inbox";
import {
  APPROVAL_LIMIT,
  CATCH_UP_LIMIT,
  SCHEDULE_APPROVAL_NOTE,
  SCHEDULE_LIMIT,
  initialNextRun,
  isApprovalId,
  isScheduleId,
  isScheduleKind,
  isValidCron,
  nextAfter,
  nextCron,
  parseScheduleAction,
  parseScheduleInput,
  type Schedule,
} from "./schedule-profile";

const columns = `id, phrase, kind, cron, interval_ms AS intervalMs, run_at AS runAt,
  action, side_effect AS sideEffect, enabled, next_run_at AS nextRunAt,
  last_run_at AS lastRunAt, created_at AS createdAt, updated_at AS updatedAt,
  (
    SELECT outcome FROM occurrences
    WHERE occurrences.schedule_id = schedules.id
    ORDER BY due_at DESC, rowid DESC
    LIMIT 1
  ) AS lastOutcome,
  (
    SELECT due_at FROM occurrences
    WHERE occurrences.schedule_id = schedules.id
    ORDER BY due_at DESC, rowid DESC
    LIMIT 1
  ) AS lastDueAt`;

type ScheduleRow = {
  id: string;
  phrase: string;
  kind: string;
  cron: string | null;
  intervalMs: number | null;
  runAt: number | null;
  action: string;
  sideEffect: number;
  enabled: number;
  nextRunAt: number;
  lastRunAt: number | null;
  lastOutcome: string | null;
  lastDueAt: number | null;
  createdAt: number;
  updatedAt: number;
};

type ApprovalRow = {
  id: string;
  scheduleId: string;
  title: string;
  exact: string;
};

export type TickRecord = {
  scheduleId: string;
  dueAt: number;
  outcome: "reminder" | "approval";
  approvalId: string | null;
};

export type ScheduleSnapshot = {
  schedules: Schedule[];
  approvals: ApprovalRequest[];
  approvalMessage: string;
  checkedAt: number | null;
  recorded: TickRecord[];
};

function rollback(db: DatabaseSync) {
  try {
    db.exec("ROLLBACK");
  } catch {
    // 事务可能尚未开始。
  }
}

function mapSchedule(row: ScheduleRow): Schedule | undefined {
  if (!isScheduleId(row.id) || !isScheduleKind(row.kind)) return undefined;
  if (!row.phrase.trim() || !row.action.trim()) return undefined;
  if (row.sideEffect !== 0 && row.sideEffect !== 1) return undefined;
  if (row.enabled !== 0 && row.enabled !== 1) return undefined;
  const nextRunAt = Number(row.nextRunAt);
  if (!Number.isSafeInteger(nextRunAt)) return undefined;
  const intervalMs = row.intervalMs === null ? null : Number(row.intervalMs);
  const runAt = row.runAt === null ? null : Number(row.runAt);
  if (row.kind === "cron" && (typeof row.cron !== "string" || !isValidCron(row.cron))) return undefined;
  if (row.kind === "interval" && (!intervalMs || !Number.isSafeInteger(intervalMs))) return undefined;
  if (row.kind === "once" && (!runAt || !Number.isSafeInteger(runAt))) return undefined;
  if (row.kind !== "cron" && row.cron !== null) return undefined;
  const lastOutcome = row.lastOutcome;
  if (lastOutcome !== null && lastOutcome !== "reminder" && lastOutcome !== "approval") return undefined;
  return {
    id: row.id,
    phrase: row.phrase,
    kind: row.kind,
    cron: row.cron,
    intervalMs,
    runAt,
    action: row.action,
    sideEffect: row.sideEffect === 1,
    enabled: row.enabled === 1,
    nextRunAt,
    lastRunAt: row.lastRunAt === null ? null : Number(row.lastRunAt),
    lastOutcome,
    lastDueAt: row.lastDueAt === null ? null : Number(row.lastDueAt),
    createdAt: Number(row.createdAt),
    updatedAt: Number(row.updatedAt),
  };
}

/** 定时任务存在数据卷的 schedules.sqlite，不写入聊天库，也不改 work.sqlite 的表。 */
export class ScheduleStore {
  readonly db: DatabaseSync;

  constructor(readonly directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    chmodSync(directory, 0o700);
    const databasePath = join(directory, "schedules.sqlite");
    this.db = new DatabaseSync(databasePath);
    chmodSync(databasePath, 0o600);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS schedules (
        id TEXT PRIMARY KEY,
        phrase TEXT NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('cron', 'interval', 'once')),
        cron TEXT,
        interval_ms INTEGER,
        run_at INTEGER,
        action TEXT NOT NULL,
        side_effect INTEGER NOT NULL CHECK(side_effect IN (0, 1)),
        enabled INTEGER NOT NULL CHECK(enabled IN (0, 1)),
        next_run_at INTEGER NOT NULL,
        last_run_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS approvals (
        id TEXT PRIMARY KEY,
        schedule_id TEXT NOT NULL,
        due_at INTEGER NOT NULL,
        title TEXT NOT NULL,
        exact TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(schedule_id, due_at)
      );
      CREATE TABLE IF NOT EXISTS occurrences (
        id TEXT PRIMARY KEY,
        schedule_id TEXT NOT NULL,
        due_at INTEGER NOT NULL,
        outcome TEXT NOT NULL CHECK(outcome IN ('reminder', 'approval')),
        approval_id TEXT,
        created_at INTEGER NOT NULL,
        UNIQUE(schedule_id, due_at)
      );
    `);
    for (const suffix of ["-wal", "-shm"]) {
      try {
        chmodSync(`${databasePath}${suffix}`, 0o600);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
  }

  list(): Schedule[] {
    const rows = this.db
      .prepare(`SELECT ${columns} FROM schedules ORDER BY created_at DESC, rowid DESC`)
      .all() as ScheduleRow[];
    return rows.flatMap((row) => {
      const schedule = mapSchedule(row);
      return schedule ? [schedule] : [];
    });
  }

  get(id: string): Schedule | undefined {
    if (!isScheduleId(id)) return undefined;
    const row = this.db.prepare(`SELECT ${columns} FROM schedules WHERE id = ?`).get(id) as
      | ScheduleRow
      | undefined;
    return row ? mapSchedule(row) : undefined;
  }

  pendingApprovals(): ApprovalRequest[] {
    const rows = this.db
      .prepare(
        `SELECT id, schedule_id AS scheduleId, title, exact
         FROM approvals ORDER BY created_at DESC, rowid DESC`,
      )
      .all() as ApprovalRow[];
    return rows.flatMap((row) => {
      if (!isApprovalId(row.id) || !isScheduleId(row.scheduleId) || !row.title.trim() || !row.exact.trim()) {
        return [];
      }
      return [
        {
          id: row.id,
          goalId: row.scheduleId,
          kind: "approval" as const,
          title: row.title,
          exact: row.exact,
          href: "/schedules",
        },
      ];
    });
  }

  snapshot(checkedAt: number | null = null, recorded: TickRecord[] = []): ScheduleSnapshot {
    return {
      schedules: this.list(),
      approvals: this.pendingApprovals(),
      approvalMessage: SCHEDULE_APPROVAL_NOTE,
      checkedAt,
      recorded,
    };
  }

  create(input: unknown, now = Date.now()): Schedule {
    const parsed = parseScheduleInput(input, now);
    if (!parsed.ok) throw new ChatError(parsed.error);
    let id = "";
    this.transaction(() => {
      const row = this.db.prepare("SELECT COUNT(*) AS count FROM schedules").get() as { count: number };
      if (Number(row.count) >= SCHEDULE_LIMIT) throw new ChatError(`最多保存 ${SCHEDULE_LIMIT} 个定时任务`);
      id = this.allocate("sch", "schedules");
      const nextRunAt = initialNextRun(parsed.value, now);
      this.db
        .prepare(
          `INSERT INTO schedules(
            id, phrase, kind, cron, interval_ms, run_at, action, side_effect, enabled,
            next_run_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        )
        .run(
          id,
          parsed.value.phrase,
          parsed.value.kind,
          parsed.value.cron,
          parsed.value.intervalMs,
          parsed.value.runAt,
          parsed.value.action,
          parsed.value.sideEffect ? 1 : 0,
          nextRunAt,
          now,
          now,
        );
    });
    const created = this.get(id);
    if (!created) throw new ChatError("定时任务已写入但无法读取", 500);
    return created;
  }

  tick(now = Date.now()): ScheduleSnapshot {
    const due = this.list().filter((item) => item.enabled && item.nextRunAt <= now);
    const recorded: TickRecord[] = [];
    for (const schedule of due) recorded.push(...this.advance(schedule.id, now));
    return this.snapshot(now, recorded);
  }

  apply(id: string, input: unknown, now = Date.now()): Schedule | { deleted: true } {
    const parsed = parseScheduleAction(input);
    if (!parsed.ok) throw new ChatError(parsed.error);
    if (parsed.value.action === "delete") {
      this.remove(id);
      return { deleted: true };
    }
    return this.setEnabled(id, parsed.value.action === "enable", now);
  }

  setEnabled(id: string, enabled: boolean, now = Date.now()): Schedule {
    const current = this.require(id);
    if (!enabled) {
      this.db.prepare("UPDATE schedules SET enabled = 0, updated_at = ? WHERE id = ?").run(now, id);
      return this.require(id);
    }
    if (current.enabled) return current;
    if (current.kind === "once") {
      if (current.lastRunAt !== null || current.runAt === null || current.runAt <= now) {
        throw new ChatError("这次单次任务已经到点或停在过去，不能再打开");
      }
      this.db
        .prepare("UPDATE schedules SET enabled = 1, next_run_at = ?, updated_at = ? WHERE id = ?")
        .run(current.runAt, now, id);
      return this.require(id);
    }
    const upcoming = upcomingRun(current, now);
    if (upcoming === null) throw new ChatError("这个定时任务没有下一次");
    this.db
      .prepare("UPDATE schedules SET enabled = 1, next_run_at = ?, updated_at = ? WHERE id = ?")
      .run(upcoming, now, id);
    return this.require(id);
  }

  remove(id: string) {
    if (!isScheduleId(id)) throw new ChatError("找不到这个定时任务", 404);
    const result = this.db.prepare("DELETE FROM schedules WHERE id = ?").run(id);
    if (Number(result.changes) !== 1) throw new ChatError("找不到这个定时任务", 404);
  }

  private advance(id: string, now: number): TickRecord[] {
    return this.transaction(() => {
      const recorded: TickRecord[] = [];
      let guard = 0;
      while (guard < CATCH_UP_LIMIT) {
        const current = this.get(id);
        if (!current || !current.enabled || current.nextRunAt > now) break;
        guard += 1;
        const dueAt = current.nextRunAt;
        recorded.push(this.writeOccurrence(current, dueAt, now));
        const next = nextAfter(current, dueAt);
        if (current.kind === "once" || next === null) {
          this.db
            .prepare("UPDATE schedules SET enabled = 0, last_run_at = ?, updated_at = ? WHERE id = ?")
            .run(dueAt, now, id);
          break;
        }
        this.db
          .prepare("UPDATE schedules SET next_run_at = ?, last_run_at = ?, updated_at = ? WHERE id = ?")
          .run(next, dueAt, now, id);
      }
      const leftover = this.get(id);
      if (leftover && leftover.enabled && leftover.nextRunAt <= now) {
        const upcoming = upcomingRun(leftover, now);
        if (upcoming === null) {
          this.db.prepare("UPDATE schedules SET enabled = 0, updated_at = ? WHERE id = ?").run(now, id);
        } else {
          this.db
            .prepare("UPDATE schedules SET next_run_at = ?, updated_at = ? WHERE id = ?")
            .run(upcoming, now, id);
        }
      }
      this.trimReminders();
      return recorded;
    });
  }

  private writeOccurrence(schedule: Schedule, dueAt: number, now: number): TickRecord {
    const existing = this.db
      .prepare(
        `SELECT outcome, approval_id AS approvalId FROM occurrences WHERE schedule_id = ? AND due_at = ?`,
      )
      .get(schedule.id, dueAt) as { outcome: string; approvalId: string | null } | undefined;
    if (existing?.outcome === "reminder" || existing?.outcome === "approval") {
      return {
        scheduleId: schedule.id,
        dueAt,
        outcome: existing.outcome,
        approvalId: existing.approvalId,
      };
    }
    const occurrenceId = this.allocate("oc", "occurrences");
    if (!schedule.sideEffect) {
      this.db
        .prepare(
          `INSERT INTO occurrences(id, schedule_id, due_at, outcome, approval_id, created_at)
           VALUES (?, ?, ?, 'reminder', NULL, ?)`,
        )
        .run(occurrenceId, schedule.id, dueAt, now);
      return { scheduleId: schedule.id, dueAt, outcome: "reminder", approvalId: null };
    }
    const count = this.db.prepare("SELECT COUNT(*) AS count FROM approvals").get() as { count: number };
    if (Number(count.count) >= APPROVAL_LIMIT) {
      throw new ChatError(`待批准最多保留 ${APPROVAL_LIMIT} 条。审批卡片还没接入，这里不能批准或拒绝。`);
    }
    const approvalId = this.allocate("ap", "approvals");
    this.db
      .prepare(
        `INSERT INTO approvals(id, schedule_id, due_at, title, exact, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(approvalId, schedule.id, dueAt, schedule.phrase, schedule.action, now);
    this.db
      .prepare(
        `INSERT INTO occurrences(id, schedule_id, due_at, outcome, approval_id, created_at)
         VALUES (?, ?, ?, 'approval', ?, ?)`,
      )
      .run(occurrenceId, schedule.id, dueAt, approvalId, now);
    return { scheduleId: schedule.id, dueAt, outcome: "approval", approvalId };
  }

  private trimReminders() {
    const row = this.db.prepare("SELECT COUNT(*) AS count FROM occurrences").get() as { count: number };
    const extra = Number(row.count) - 400;
    if (extra <= 0) return;
    this.db
      .prepare(
        `DELETE FROM occurrences WHERE id IN (
          SELECT id FROM occurrences WHERE outcome = 'reminder' ORDER BY created_at ASC, rowid ASC LIMIT ?
        )`,
      )
      .run(extra);
  }

  private require(id: string) {
    const schedule = this.get(id);
    if (!schedule) throw new ChatError("找不到这个定时任务", 404);
    return schedule;
  }

  private transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      rollback(this.db);
      throw error;
    }
  }

  private allocate(prefix: "sch" | "ap" | "oc", table: "schedules" | "approvals" | "occurrences") {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const id = `${prefix}_${randomBytes(8).toString("hex")}`;
      if (!this.db.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(id)) return id;
    }
    throw new ChatError("暂时无法分配编号，请重试", 503);
  }
}

function upcomingRun(schedule: Pick<Schedule, "kind" | "cron" | "intervalMs">, now: number) {
  if (schedule.kind === "interval") return now + (schedule.intervalMs ?? 60_000);
  if (schedule.kind === "cron") return nextCron(schedule.cron ?? "", now);
  return null;
}

let singleton: ScheduleStore | undefined;

function dataDirectory() {
  return process.env.DATA_DIR || join(process.cwd(), "data");
}

export function getScheduleStore() {
  const directory = dataDirectory();
  if (!singleton || singleton.directory !== directory) {
    singleton?.db.close();
    singleton = new ScheduleStore(directory);
  }
  return singleton;
}

export function closeScheduleStore() {
  singleton?.db.close();
  singleton = undefined;
}

export function listPendingApprovals() {
  return getScheduleStore().pendingApprovals();
}
