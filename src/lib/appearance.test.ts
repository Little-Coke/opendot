import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { APPEARANCE_STORAGE_KEY, appearanceBootScript, appearanceTokens, resolveMode } from "./appearance";

function channel(value: number) {
  const normalized = value / 255;
  return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
}

function contrast(first: string, second: string) {
  function luminance(hex: string) {
    const value = hex.slice(1);
    const red = channel(Number.parseInt(value.slice(0, 2), 16));
    const green = channel(Number.parseInt(value.slice(2, 4), 16));
    const blue = channel(Number.parseInt(value.slice(4, 6), 16));
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  }
  const lighter = Math.max(luminance(first), luminance(second));
  const darker = Math.min(luminance(first), luminance(second));
  return (lighter + 0.05) / (darker + 0.05);
}

function runBoot(options: { stored?: string | null; matches?: boolean; attrs?: Record<string, string> } = {}) {
  const attrs = { ...(options.attrs ?? {}) };
  const style: { colorScheme?: string } = {};
  const listeners: Array<() => void> = [];
  const state = { matches: options.matches ?? false };
  const meta = { content: "" };
  const root = {
    getAttribute: (key: string) => (Object.prototype.hasOwnProperty.call(attrs, key) ? attrs[key] : null),
    setAttribute: (key: string, value: string) => {
      attrs[key] = value;
    },
    style,
  };
  const document = {
    documentElement: root,
    querySelector: () => ({
      setAttribute: (_name: string, value: string) => {
        meta.content = value;
      },
    }),
  };
  const localStorage = { getItem: () => options.stored ?? null };
  const window = {
    matchMedia: () => ({
      get matches() {
        return state.matches;
      },
      addEventListener: (_event: string, listener: () => void) => listeners.push(listener),
    }),
  };
  runInNewContext(appearanceBootScript(), { document, localStorage, window, JSON });
  return { attrs, style, listeners, meta, state };
}

describe("appearance before paint", () => {
  it("resolves an explicit theme without waiting for the system", () => {
    expect(resolveMode("dark", false)).toBe("dark");
    expect(resolveMode("light", true)).toBe("light");
    expect(resolveMode("system", true)).toBe("dark");
    expect(resolveMode("system", false)).toBe("light");
  });

  it("applies a saved theme from storage before the page can paint", () => {
    const script = appearanceBootScript();
    expect(script.startsWith("(function(){")).toBe(true);
    expect(script).toContain(APPEARANCE_STORAGE_KEY);
    expect(script).not.toContain("fetch");
    expect(script).not.toContain("/api/chat");
    expect(script).not.toContain("</");
    const result = runBoot({
      stored: JSON.stringify({ theme: "dark", palette: "sea", font: "kai", displayName: "阿越" }),
      matches: false,
      attrs: { "data-theme": "system", "data-palette": "pine", "data-font": "system" },
    });
    expect(result.attrs).toMatchObject({
      "data-theme": "dark",
      "data-palette": "sea",
      "data-font": "kai",
      "data-resolved": "dark",
    });
    expect(result.style.colorScheme).toBe("dark");
    expect(result.meta.content).toBe(appearanceTokens.dark.bg);
  });

  it("keeps the server theme when this browser has no saved preference", () => {
    const result = runBoot({
      stored: null,
      matches: false,
      attrs: { "data-theme": "dark", "data-palette": "plum", "data-font": "song" },
    });
    expect(result.attrs["data-theme"]).toBe("dark");
    expect(result.attrs["data-palette"]).toBe("plum");
    expect(result.attrs["data-font"]).toBe("song");
    expect(result.attrs["data-resolved"]).toBe("dark");
  });

  it("ignores an invalid preference and follows the system", () => {
    const result = runBoot({
      stored: JSON.stringify({ theme: "blue", palette: "sea", font: "comic" }),
      matches: true,
    });
    expect(result.attrs["data-theme"]).toBe("system");
    expect(result.attrs["data-palette"]).toBe("sea");
    expect(result.attrs["data-font"]).toBe("system");
    expect(result.attrs["data-resolved"]).toBe("dark");
    result.state.matches = false;
    result.listeners[0]?.();
    expect(result.attrs["data-resolved"]).toBe("light");
    expect(result.meta.content).toBe(appearanceTokens.light.bg);
  });

  it("keeps sidebar, chat, and work colors readable in both themes", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    expect(layout).toContain("<head>");
    expect(layout).toContain("appearanceBootScript()");
    expect(layout).toContain("readDocumentAppearance()");
    expect(css).toContain('html[data-theme="dark"]');
    expect(css).toContain('html[data-theme="system"]');
    expect(css).toContain("--font-song");
    expect(css).toContain("--font-kai");
    expect(css).toContain("--font-mono");
    for (const mode of [appearanceTokens.light, appearanceTokens.dark]) {
      expect(css).toContain(mode.bg);
      expect(css).toContain(mode.text);
      expect(css).toContain(mode.sidebar);
      expect(css).toContain(mode.userBubble);
      expect(contrast(mode.text, mode.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode.text, mode.sidebar)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode.text, mode.panel)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode.text, mode.userBubble)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode.muted, mode.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode.muted, mode.sidebar)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode.muted, mode.panel)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode.nav, mode.sidebar)).toBeGreaterThanOrEqual(4.5);
      for (const palette of Object.values(mode.palettes)) {
        expect(css).toContain(palette.accent);
        expect(css).toContain(palette.accentStrong);
        expect(css).toContain(palette.accentSoft);
        expect(contrast(mode.onAccent, palette.accent)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(mode.onAccent, palette.accentStrong)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(palette.accent, mode.bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(palette.accent, palette.accentSoft)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
