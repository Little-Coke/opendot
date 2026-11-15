import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatStore } from "./chat-store";
import { closeDotStore, DotStore } from "./dots";
import { closePreferenceStore, getPreferenceStore, PreferenceStore } from "./preferences";

const chatText = "聊天原文-第11天-甲";
const displayName = "显示名-第11天-乙";

describe("preference store", () => {
  let directory = "";
  let extra = "";
  let store: PreferenceStore | undefined;

  afterEach(() => {
    try {
      store?.db.close();
    } catch {
      // 本例里可能已经关掉。
    }
    store = undefined;
    closePreferenceStore();
    closeDotStore();
    vi.unstubAllEnvs();
    if (directory) rmSync(directory, { recursive: true, force: true });
    if (extra) rmSync(extra, { recursive: true, force: true });
    directory = "";
    extra = "";
  });

  function open() {
    directory = mkdtempSync(join(tmpdir(), "opendot-preferences-"));
    store = new PreferenceStore(directory);
    return store;
  }

  function contains(prefix: string, needle: string) {
    return readdirSync(directory)
      .filter((name) => name.startsWith(prefix))
      .map((name) => readFileSync(join(directory, name)))
      .some((file) => file.includes(Buffer.from(needle)));
  }

  it("stores profile and appearance in settings.sqlite", () => {
    const current = open();
    chmodSync(directory, 0o755);
    chmodSync(join(directory, "settings.sqlite"), 0o644);
    current.db.close();
    store = new PreferenceStore(directory);
    expect(statSync(directory).mode & 0o777).toBe(0o700);
    expect(statSync(join(directory, "settings.sqlite")).mode & 0o777).toBe(0o600);
    expect(statSync(join(directory, "settings.sqlite-wal")).mode & 0o777).toBe(0o600);
    expect(store.read()).toMatchObject({
      displayName: "个人空间",
      avatar: "🙂",
      theme: "system",
      palette: "pine",
      font: "system",
      sendMode: "queue",
    });
    const names = readdirSync(directory);
    expect(names.some((name) => name.startsWith("settings.sqlite"))).toBe(true);
    expect(names.some((name) => name.startsWith("opendot"))).toBe(false);
    expect(names.some((name) => name.startsWith("dots"))).toBe(false);
    expect(names.some((name) => name.startsWith("work"))).toBe(false);
    expect(names.some((name) => name.startsWith("memory"))).toBe(false);
    expect(names.some((name) => name.startsWith("channels"))).toBe(false);
    const tables = store.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => String(row.name));
    expect(tables).toContain("preferences");
    expect(tables).not.toContain("turns");
    expect(tables).not.toContain("dots");
    expect(tables).not.toContain("goals");
    expect(tables).not.toContain("memories");
    expect(tables).not.toContain("channels");
  });

  it("keeps a saved profile after the database is reopened", () => {
    const current = open();
    expect(
      current.save({
        displayName,
        avatar: "🌟",
        theme: "dark",
        palette: "amber",
        font: "song",
        sendMode: "steer",
      }),
    ).toMatchObject({
      displayName,
      avatar: "🌟",
      theme: "dark",
      palette: "amber",
      font: "song",
      sendMode: "steer",
    });
    current.save({ displayName: "只改名字" });
    expect(current.read()).toMatchObject({ displayName: "只改名字", avatar: "🌟", theme: "dark", sendMode: "steer" });
    current.db.close();
    store = new PreferenceStore(directory);
    expect(store.read()).toMatchObject({ displayName: "只改名字", avatar: "🌟", font: "song" });
  });

  it("does not rename dots or rewrite chat records", () => {
    const current = open();
    const dots = new DotStore(directory);
    const created = dots.create({ name: "记录员", shape: "circle", color: "#3ecf8e", role: "记事" });
    const chat = new ChatStore(directory);
    const turn = chat.begin("day11-turn", chatText);
    chat.complete(turn.id, turn.attempt, "回复还在", "demo", {});
    current.save({ displayName: "小点", avatar: "😎" });
    current.db.exec("PRAGMA wal_checkpoint(FULL)");
    chat.db.exec("PRAGMA wal_checkpoint(FULL)");
    dots.db.exec("PRAGMA wal_checkpoint(FULL)");
    expect(dots.get(created.id)?.name).toBe("记录员");
    expect(chat.history().map((item) => item.content)).toEqual([chatText]);
    expect(contains("settings.sqlite", chatText)).toBe(false);
    expect(contains("opendot.sqlite", "小点")).toBe(false);
    expect(contains("dots.sqlite", "😎")).toBe(false);
    expect(() => current.save({ avatar: "记录员" })).toThrow(/表情/);
    expect(current.read()).toMatchObject({ displayName: "小点", avatar: "😎" });
    dots.db.close();
    chat.db.close();
  });

  it("follows DATA_DIR and keeps preferences in that volume", () => {
    directory = mkdtempSync(join(tmpdir(), "opendot-preferences-a-"));
    extra = mkdtempSync(join(tmpdir(), "opendot-preferences-b-"));
    vi.stubEnv("DATA_DIR", directory);
    getPreferenceStore().save({ displayName, avatar: "📚" });
    closePreferenceStore();
    vi.stubEnv("DATA_DIR", extra);
    expect(getPreferenceStore().read().displayName).toBe("个人空间");
    expect(getPreferenceStore().directory).toBe(extra);
    closePreferenceStore();
    vi.stubEnv("DATA_DIR", directory);
    expect(getPreferenceStore().read()).toMatchObject({ displayName, avatar: "📚" });
  });
});
