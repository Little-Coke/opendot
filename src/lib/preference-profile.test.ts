import { describe, expect, it } from "vitest";
import {
  DEFAULT_PREFERENCES,
  fontLabel,
  isEmojiAvatar,
  mergePreferences,
  paletteLabel,
  parsePreferencePatch,
  sendModeLabel,
  themeLabel,
} from "./preference-profile";

describe("preference profile", () => {
  it("starts from a personal profile that does not rename a dot", () => {
    expect(DEFAULT_PREFERENCES).toEqual({
      displayName: "个人空间",
      avatar: "🙂",
      theme: "system",
      palette: "pine",
      font: "system",
      sendMode: "queue",
    });
    expect(themeLabel("system")).toBe("跟随系统");
    expect(paletteLabel("sea")).toBe("海蓝");
    expect(fontLabel("kai")).toBe("楷体");
    expect(sendModeLabel("steer")).toBe("引导");
  });

  it("accepts a partial update and ignores dot fields", () => {
    const parsed = parsePreferencePatch({ displayName: "  阿越  ", name: "小点", dotName: "记录员" });
    expect(parsed).toEqual({ ok: true, value: { displayName: "阿越" } });
    expect(mergePreferences(DEFAULT_PREFERENCES, parsed.ok ? parsed.value : {})).toMatchObject({
      displayName: "阿越",
      avatar: "🙂",
      sendMode: "queue",
    });
  });

  it("rejects an empty change, a bad theme, and a name that is not a profile", () => {
    expect(parsePreferencePatch(null).ok).toBe(false);
    expect(parsePreferencePatch([]).ok).toBe(false);
    expect(parsePreferencePatch({}).ok).toBe(false);
    expect(parsePreferencePatch({ theme: "blue" })).toMatchObject({ ok: false });
    expect(parsePreferencePatch({ palette: "red" })).toMatchObject({ ok: false });
    expect(parsePreferencePatch({ font: "comic" })).toMatchObject({ ok: false });
    expect(parsePreferencePatch({ sendMode: "send" })).toMatchObject({ ok: false });
    expect(parsePreferencePatch({ displayName: "   " })).toMatchObject({ ok: false });
    expect(parsePreferencePatch({ displayName: "名".repeat(33) })).toMatchObject({ ok: false });
    expect(parsePreferencePatch({ displayName: "第一行\n第二行" })).toMatchObject({ ok: false });
    expect(parsePreferencePatch({ theme: "light", palette: "amber", font: "song", sendMode: "steer" })).toEqual({
      ok: true,
      value: { theme: "light", palette: "amber", font: "song", sendMode: "steer" },
    });
  });

  it("accepts one emoji and rejects text or two emoji", () => {
    expect(isEmojiAvatar("🙂")).toBe(true);
    expect(isEmojiAvatar("☕")).toBe(true);
    expect(isEmojiAvatar("👨‍👩‍👧‍👦")).toBe(true);
    expect(isEmojiAvatar("👍🏻")).toBe(true);
    expect(parsePreferencePatch({ avatar: " 🌟 " })).toEqual({ ok: true, value: { avatar: "🌟" } });
    expect(isEmojiAvatar("小点")).toBe(false);
    expect(isEmojiAvatar("🙂🙂")).toBe(false);
    expect(isEmojiAvatar("a")).toBe(false);
    expect(isEmojiAvatar("")).toBe(false);
    expect(parsePreferencePatch({ avatar: "记录员" })).toMatchObject({ ok: false });
  });
});
