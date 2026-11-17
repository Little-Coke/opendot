import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { ChatError } from "./chat-store";
import {
  CAPABILITY_LIMIT,
  MCP_CONSENT_ERROR,
  isCapabilityId,
  isCapabilityKind,
  parseCapabilityAction,
  parseCapabilityDraft,
  type Capability,
} from "./capability-profile";

const columns = `id, kind, name, summary, locator, enabled, consented_at AS consentedAt,
  created_at AS createdAt, updated_at AS updatedAt`;

type CapabilityRow = {
  id: string;
  kind: string;
  name: string;
  summary: string;
  locator: string;
  enabled: number;
  consentedAt: number | null;
  createdAt: number;
  updatedAt: number;
};

function mapCapability(row: CapabilityRow): Capability | undefined {
  if (!isCapabilityId(row.id) || !isCapabilityKind(row.kind)) return undefined;
  if (!row.name.trim() || !row.summary.trim()) return undefined;
  if (row.kind === "mcp" && !row.locator.trim()) return undefined;
  if (row.kind === "skill" && row.locator !== "") return undefined;
  if (row.enabled !== 0 && row.enabled !== 1) return undefined;
  if (row.kind === "skill" && row.consentedAt !== null) return undefined;
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    summary: row.summary,
    locator: row.locator,
    enabled: row.enabled === 1,
    consentedAt: row.consentedAt === null ? null : Number(row.consentedAt),
    createdAt: Number(row.createdAt),
    updatedAt: Number(row.updatedAt),
  };
}

/** 能力库存在数据卷的 capabilities.sqlite。只登记 MCP 和技能，不启动进程，也不连接地址。 */
export class CapabilityStore {
  readonly db: DatabaseSync;

  constructor(readonly directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    chmodSync(directory, 0o700);
    const databasePath = join(directory, "capabilities.sqlite");
    this.db = new DatabaseSync(databasePath);
    chmodSync(databasePath, 0o600);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS capabilities (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK(kind IN ('mcp', 'skill')),
        name TEXT NOT NULL,
        summary TEXT NOT NULL,
        locator TEXT NOT NULL,
        enabled INTEGER NOT NULL CHECK(enabled IN (0, 1)),
        consented_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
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

  list(): Capability[] {
    const rows = this.db
      .prepare(`SELECT ${columns} FROM capabilities ORDER BY created_at DESC, rowid DESC`)
      .all() as CapabilityRow[];
    return rows.flatMap((row) => {
      const item = mapCapability(row);
      return item ? [item] : [];
    });
  }

  get(id: string): Capability | undefined {
    if (!isCapabilityId(id)) return undefined;
    const row = this.db.prepare(`SELECT ${columns} FROM capabilities WHERE id = ?`).get(id) as
      | CapabilityRow
      | undefined;
    return row ? mapCapability(row) : undefined;
  }

  create(input: unknown, now = Date.now()): Capability {
    const parsed = parseCapabilityDraft(input);
    if (!parsed.ok) throw new ChatError(parsed.error);
    let id = "";
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db.prepare("SELECT COUNT(*) AS count FROM capabilities").get() as { count: number };
      if (Number(row.count) >= CAPABILITY_LIMIT) throw new ChatError(`最多登记 ${CAPABILITY_LIMIT} 项能力`);
      id = this.allocate();
      const enabled = parsed.value.kind === "skill" ? 1 : 0;
      this.db
        .prepare(
          `INSERT INTO capabilities(
            id, kind, name, summary, locator, enabled, consented_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        )
        .run(id, parsed.value.kind, parsed.value.name, parsed.value.summary, parsed.value.locator, enabled, now, now);
      this.db.exec("COMMIT");
    } catch (error) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // 事务可能尚未开始。
      }
      throw error;
    }
    const created = this.get(id);
    if (!created) throw new ChatError("能力已写入但无法读取", 500);
    return created;
  }

  apply(id: string, input: unknown, now = Date.now()): Capability | { deleted: true } {
    const parsed = parseCapabilityAction(input);
    if (!parsed.ok) throw new ChatError(parsed.error);
    if (parsed.value.action === "delete") {
      this.remove(id);
      return { deleted: true };
    }
    if (parsed.value.action === "disable") return this.setEnabled(id, false, false, now);
    return this.setEnabled(id, true, parsed.value.consent, now);
  }

  private setEnabled(id: string, enabled: boolean, consent = false, now = Date.now()) {
    const current = this.require(id);
    if (!enabled) {
      this.db.prepare("UPDATE capabilities SET enabled = 0, updated_at = ? WHERE id = ?").run(now, id);
      return this.require(id);
    }
    if (current.kind === "mcp" && current.consentedAt === null && !consent) throw new ChatError(MCP_CONSENT_ERROR);
    const consentedAt = current.kind === "mcp" ? (current.consentedAt ?? now) : null;
    this.db
      .prepare("UPDATE capabilities SET enabled = 1, consented_at = ?, updated_at = ? WHERE id = ?")
      .run(consentedAt, now, id);
    return this.require(id);
  }

  private remove(id: string) {
    if (!isCapabilityId(id)) throw new ChatError("找不到这项能力", 404);
    const result = this.db.prepare("DELETE FROM capabilities WHERE id = ?").run(id);
    if (Number(result.changes) !== 1) throw new ChatError("找不到这项能力", 404);
  }

  private require(id: string) {
    const item = this.get(id);
    if (!item) throw new ChatError("找不到这项能力", 404);
    return item;
  }

  private allocate() {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const id = `cap_${randomBytes(8).toString("hex")}`;
      if (!this.db.prepare("SELECT id FROM capabilities WHERE id = ?").get(id)) return id;
    }
    throw new ChatError("暂时无法分配编号，请重试", 503);
  }
}

let singleton: CapabilityStore | undefined;

export function getCapabilityStore() {
  const directory = process.env.DATA_DIR || join(process.cwd(), "data");
  if (!singleton || singleton.directory !== directory) {
    singleton?.db.close();
    singleton = new CapabilityStore(directory);
  }
  return singleton;
}

export function closeCapabilityStore() {
  singleton?.db.close();
  singleton = undefined;
}
