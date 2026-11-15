import { chmodSync, mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { ChatError } from "./chat-store";
import {
  DEFAULT_PREFERENCES,
  isPreferences,
  mergePreferences,
  parsePreferencePatch,
  type Appearance,
  type Preferences,
} from "./preference-profile";

const columns = `display_name AS displayName, avatar, theme, palette, font,
  send_mode AS sendMode`;

type PreferenceRow = {
  displayName: string;
  avatar: string;
  theme: string;
  palette: string;
  font: string;
  sendMode: string;
};

function mapRow(row: PreferenceRow | undefined): Preferences {
  if (!row) return { ...DEFAULT_PREFERENCES };
  const candidate = {
    displayName: typeof row.displayName === "string" ? row.displayName.trim() : "",
    avatar: typeof row.avatar === "string" ? row.avatar.trim() : "",
    theme: row.theme,
    palette: row.palette,
    font: row.font,
    sendMode: row.sendMode,
  };
  return isPreferences(candidate) ? candidate : { ...DEFAULT_PREFERENCES };
}

/** 个人设置存在数据卷的 settings.sqlite，不写入聊天库、dots.sqlite、work.sqlite、memory.sqlite 或 channels.sqlite。 */
export class PreferenceStore {
  readonly db: DatabaseSync;

  constructor(readonly directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    chmodSync(directory, 0o700);
    const databasePath = join(directory, "settings.sqlite");
    this.db = new DatabaseSync(databasePath);
    chmodSync(databasePath, 0o600);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS preferences (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        display_name TEXT NOT NULL,
        avatar TEXT NOT NULL,
        theme TEXT NOT NULL CHECK (theme IN ('light', 'dark', 'system')),
        palette TEXT NOT NULL CHECK (palette IN ('pine', 'sea', 'amber', 'plum')),
        font TEXT NOT NULL CHECK (font IN ('system', 'song', 'kai', 'mono')),
        send_mode TEXT NOT NULL CHECK (send_mode IN ('queue', 'steer'))
      );
      INSERT OR IGNORE INTO preferences(
        id, display_name, avatar, theme, palette, font, send_mode
      ) VALUES (1, '个人空间', '🙂', 'system', 'pine', 'system', 'queue');
    `);
    for (const suffix of ["-wal", "-shm"]) {
      try {
        chmodSync(`${databasePath}${suffix}`, 0o600);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
  }

  read(): Preferences {
    const row = this.db.prepare(`SELECT ${columns} FROM preferences WHERE id = 1`).get() as
      | PreferenceRow
      | undefined;
    return mapRow(row);
  }

  save(input: unknown): Preferences {
    const parsed = parsePreferencePatch(input);
    if (!parsed.ok) throw new ChatError(parsed.error);
    const next = mergePreferences(this.read(), parsed.value);
    this.db
      .prepare(
        `UPDATE preferences
         SET display_name = ?, avatar = ?, theme = ?, palette = ?, font = ?, send_mode = ?
         WHERE id = 1`,
      )
      .run(next.displayName, next.avatar, next.theme, next.palette, next.font, next.sendMode);
    return this.read();
  }
}

let singleton: PreferenceStore | undefined;

export function getPreferenceStore() {
  const directory = process.env.DATA_DIR || join(process.cwd(), "data");
  if (!singleton || singleton.directory !== directory) {
    singleton?.db.close();
    singleton = new PreferenceStore(directory);
  }
  return singleton;
}

export function closePreferenceStore() {
  singleton?.db.close();
  singleton = undefined;
}

export function readPreferences(store = getPreferenceStore()) {
  return store.read();
}

export function savePreferences(input: unknown, store = getPreferenceStore()) {
  return store.save(input);
}

/** 布局在绘制前读取外观。数据库不可用时退回默认，避免整页打不开。 */
export function readDocumentAppearance(store = getPreferenceStore()): Appearance {
  try {
    const prefs = store.read();
    return { theme: prefs.theme, palette: prefs.palette, font: prefs.font };
  } catch {
    return {
      theme: DEFAULT_PREFERENCES.theme,
      palette: DEFAULT_PREFERENCES.palette,
      font: DEFAULT_PREFERENCES.font,
    };
  }
}
