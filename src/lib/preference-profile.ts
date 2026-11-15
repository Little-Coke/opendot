export const DISPLAY_NAME_MAX = 32;
export const AVATAR_MAX = 16;

export const THEMES = [
  { id: "light", label: "浅色" },
  { id: "dark", label: "深色" },
  { id: "system", label: "跟随系统" },
] as const;

export const PALETTES = [
  { id: "pine", label: "松绿" },
  { id: "sea", label: "海蓝" },
  { id: "amber", label: "琥珀" },
  { id: "plum", label: "梅紫" },
] as const;

export const FONTS = [
  { id: "system", label: "系统默认" },
  { id: "song", label: "宋体" },
  { id: "kai", label: "楷体" },
  { id: "mono", label: "等宽" },
] as const;

export const SEND_MODES = [
  {
    id: "queue",
    label: "排队",
    detail: "正在回复时，新消息先排进队列，等这一轮结束再发送。",
  },
  {
    id: "steer",
    label: "引导",
    detail: "正在回复时，新消息用来引导当前这一轮。",
  },
] as const;

export const AVATARS = [
  { id: "🙂", label: "微笑" },
  { id: "😊", label: "开心" },
  { id: "😎", label: "墨镜" },
  { id: "🤓", label: "眼镜" },
  { id: "😺", label: "猫咪" },
  { id: "🌟", label: "星星" },
  { id: "🍀", label: "四叶草" },
  { id: "🔥", label: "火焰" },
  { id: "🌙", label: "月亮" },
  { id: "🎯", label: "目标" },
  { id: "📚", label: "书本" },
  { id: "☕", label: "咖啡" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];
export type PaletteId = (typeof PALETTES)[number]["id"];
export type FontId = (typeof FONTS)[number]["id"];
export type SendMode = (typeof SEND_MODES)[number]["id"];

export type Preferences = {
  displayName: string;
  avatar: string;
  theme: ThemeId;
  palette: PaletteId;
  font: FontId;
  sendMode: SendMode;
};

export type Appearance = Pick<Preferences, "theme" | "palette" | "font">;

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

export const DEFAULT_PREFERENCES: Preferences = {
  displayName: "个人空间",
  avatar: "🙂",
  theme: "system",
  palette: "pine",
  font: "system",
  sendMode: "queue",
};

export const PREFERENCES_EVENT = "opendot-preferences";

const CONTROL = /[\u0000-\u001f\u007f\u2028\u2029]/;

const segmenter = new Intl.Segmenter("zh", { granularity: "grapheme" });

function fail<T>(error: string): ParseResult<T> {
  return { ok: false, error };
}

export function isTheme(value: string): value is ThemeId {
  return THEMES.some((item) => item.id === value);
}

export function isPalette(value: string): value is PaletteId {
  return PALETTES.some((item) => item.id === value);
}

export function isFont(value: string): value is FontId {
  return FONTS.some((item) => item.id === value);
}

export function isSendMode(value: string): value is SendMode {
  return SEND_MODES.some((item) => item.id === value);
}

export function themeLabel(theme: ThemeId) {
  return THEMES.find((item) => item.id === theme)?.label ?? "跟随系统";
}

export function paletteLabel(palette: PaletteId) {
  return PALETTES.find((item) => item.id === palette)?.label ?? "松绿";
}

export function fontLabel(font: FontId) {
  return FONTS.find((item) => item.id === font)?.label ?? "系统默认";
}

export function sendModeLabel(mode: SendMode) {
  return SEND_MODES.find((item) => item.id === mode)?.label ?? "排队";
}

export function isEmojiAvatar(value: string) {
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (!text || text !== value || text.length > AVATAR_MAX) return false;
  if (CONTROL.test(text)) return false;
  if (/\p{L}|\p{N}/u.test(text)) return false;
  if (!/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(text)) return false;
  return [...segmenter.segment(text)].length === 1;
}

export function isPreferences(value: unknown): value is Preferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.displayName === "string" &&
    item.displayName.trim() === item.displayName &&
    item.displayName.length > 0 &&
    item.displayName.length <= DISPLAY_NAME_MAX &&
    !CONTROL.test(item.displayName) &&
    typeof item.avatar === "string" &&
    isEmojiAvatar(item.avatar) &&
    typeof item.theme === "string" &&
    isTheme(item.theme) &&
    typeof item.palette === "string" &&
    isPalette(item.palette) &&
    typeof item.font === "string" &&
    isFont(item.font) &&
    typeof item.sendMode === "string" &&
    isSendMode(item.sendMode)
  );
}

export function parsePreferencePatch(input: unknown): ParseResult<Partial<Preferences>> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return fail("个人设置格式不正确");
  }
  const value = input as Record<string, unknown>;
  const patch: Partial<Preferences> = {};
  let seen = false;

  if (value.displayName !== undefined) {
    seen = true;
    if (typeof value.displayName !== "string") return fail("显示名格式不正确");
    const text = value.displayName.trim();
    if (!text) return fail("请填写显示名");
    if (text.length > DISPLAY_NAME_MAX) return fail(`显示名请控制在 ${DISPLAY_NAME_MAX} 个字以内`);
    if (CONTROL.test(text)) return fail("显示名不能包含换行或控制字符");
    patch.displayName = text;
  }
  if (value.avatar !== undefined) {
    seen = true;
    if (typeof value.avatar !== "string" || !isEmojiAvatar(value.avatar.trim())) {
      return fail("请使用一个表情作为头像");
    }
    patch.avatar = value.avatar.trim();
  }
  if (value.theme !== undefined) {
    seen = true;
    if (typeof value.theme !== "string" || !isTheme(value.theme)) {
      return fail("请选择浅色、深色或跟随系统");
    }
    patch.theme = value.theme;
  }
  if (value.palette !== undefined) {
    seen = true;
    if (typeof value.palette !== "string" || !isPalette(value.palette)) {
      return fail("请选择配色");
    }
    patch.palette = value.palette;
  }
  if (value.font !== undefined) {
    seen = true;
    if (typeof value.font !== "string" || !isFont(value.font)) return fail("请选择字体");
    patch.font = value.font;
  }
  if (value.sendMode !== undefined) {
    seen = true;
    if (typeof value.sendMode !== "string" || !isSendMode(value.sendMode)) {
      return fail("请选择排队或引导");
    }
    patch.sendMode = value.sendMode;
  }
  if (!seen) return fail("没有要保存的内容");
  return { ok: true, value: patch };
}

export function mergePreferences(current: Preferences, patch: Partial<Preferences>): Preferences {
  return {
    displayName: patch.displayName ?? current.displayName,
    avatar: patch.avatar ?? current.avatar,
    theme: patch.theme ?? current.theme,
    palette: patch.palette ?? current.palette,
    font: patch.font ?? current.font,
    sendMode: patch.sendMode ?? current.sendMode,
  };
}
