import {
  FONTS,
  PALETTES,
  THEMES,
  isPreferences,
  type Appearance,
  type Preferences,
  type ThemeId,
} from "./preference-profile";

export const APPEARANCE_STORAGE_KEY = "opendot-appearance";

export const appearanceTokens = {
  light: {
    bg: "#fbfcfd",
    sidebar: "#edf1f4",
    panel: "#ffffff",
    text: "#243640",
    muted: "#5a6e7c",
    nav: "#566b77",
    onAccent: "#ffffff",
    userBubble: "#edf3f3",
    palettes: {
      pine: { accent: "#237665", accentStrong: "#195e50", accentSoft: "#e6f2ed" },
      sea: { accent: "#1a6278", accentStrong: "#12485a", accentSoft: "#e4f2f6" },
      amber: { accent: "#7a4f0c", accentStrong: "#5c3b09", accentSoft: "#f8f1e4" },
      plum: { accent: "#6d356c", accentStrong: "#522852", accentSoft: "#f6eaf5" },
    },
  },
  dark: {
    bg: "#12171b",
    sidebar: "#1a2127",
    panel: "#222b33",
    text: "#e8eef2",
    muted: "#b7c4cc",
    nav: "#d5dee4",
    onAccent: "#142018",
    userBubble: "#2a3840",
    palettes: {
      pine: { accent: "#8fd9c6", accentStrong: "#6ec4af", accentSoft: "#1a3330" },
      sea: { accent: "#9ed4e6", accentStrong: "#7ec4dc", accentSoft: "#16323c" },
      amber: { accent: "#f0cb86", accentStrong: "#e2b86a", accentSoft: "#3a2e18" },
      plum: { accent: "#f0c0ea", accentStrong: "#e0a8d8", accentSoft: "#3a2438" },
    },
  },
} as const;

export function resolveMode(theme: ThemeId, systemDark: boolean): "light" | "dark" {
  if (theme === "dark") return "dark";
  if (theme === "light") return "light";
  return systemDark ? "dark" : "light";
}

export function appearanceBootScript() {
  const themes = THEMES.map((item) => item.id);
  const palettes = PALETTES.map((item) => item.id);
  const fonts = FONTS.map((item) => item.id);
  return `(function(){
var key=${JSON.stringify(APPEARANCE_STORAGE_KEY)};
var themes=${JSON.stringify(themes)};
var palettes=${JSON.stringify(palettes)};
var fonts=${JSON.stringify(fonts)};
var light=${JSON.stringify(appearanceTokens.light.bg)};
var dark=${JSON.stringify(appearanceTokens.dark.bg)};
var root=document.documentElement;
var stored=null;
try{stored=JSON.parse(localStorage.getItem(key)||"null");}catch(error){stored=null;}
function known(list,value){return typeof value==="string"&&list.indexOf(value)!==-1;}
if(stored&&typeof stored==="object"){
if(known(themes,stored.theme))root.setAttribute("data-theme",stored.theme);
if(known(palettes,stored.palette))root.setAttribute("data-palette",stored.palette);
if(known(fonts,stored.font))root.setAttribute("data-font",stored.font);
}
if(!known(themes,root.getAttribute("data-theme")))root.setAttribute("data-theme","system");
if(!known(palettes,root.getAttribute("data-palette")))root.setAttribute("data-palette","pine");
if(!known(fonts,root.getAttribute("data-font")))root.setAttribute("data-font","system");
function systemDark(){try{return window.matchMedia("(prefers-color-scheme: dark)").matches===true;}catch(error){return false;}}
function paint(){
var theme=root.getAttribute("data-theme");
var mode=theme==="dark"||(theme!=="light"&&systemDark())?"dark":"light";
root.setAttribute("data-resolved",mode);
root.style.colorScheme=mode;
var meta=document.querySelector('meta[name="theme-color"]');
if(meta)meta.setAttribute("content",mode==="dark"?dark:light);
}
paint();
try{
var media=window.matchMedia("(prefers-color-scheme: dark)");
if(media.addEventListener)media.addEventListener("change",function(){if(root.getAttribute("data-theme")==="system")paint();});
}catch(error){}
})();`;
}

function systemPrefersDark() {
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

export function previewAppearance(prefs: Appearance) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.setAttribute("data-theme", prefs.theme);
  root.setAttribute("data-palette", prefs.palette);
  root.setAttribute("data-font", prefs.font);
  const mode = resolveMode(prefs.theme, systemPrefersDark());
  root.setAttribute("data-resolved", mode);
  root.style.colorScheme = mode;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", mode === "dark" ? appearanceTokens.dark.bg : appearanceTokens.light.bg);
}

export function persistAppearance(prefs: Preferences) {
  previewAppearance(prefs);
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // 无痕模式可能拒绝写入，服务端仍保存。
  }
}

export function readCachedPreferences(): Preferences | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(APPEARANCE_STORAGE_KEY) || "null");
    return isPreferences(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
