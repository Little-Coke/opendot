"use client";

import { useEffect, useRef, useState } from "react";
import { previewAppearance } from "@/lib/appearance";
import { applySavedPreferences, loadPreferences } from "@/lib/preference-client";
import {
  AVATARS,
  FONTS,
  PALETTES,
  SEND_MODES,
  THEMES,
  isPreferences,
  parsePreferencePatch,
  type FontId,
  type PaletteId,
  type Preferences,
  type SendMode,
  type ThemeId,
} from "@/lib/preference-profile";
import styles from "./preferences-form.module.css";

export function PreferencesForm() {
  const [draft, setDraft] = useState<Preferences | null>(null);
  const [customAvatar, setCustomAvatar] = useState("");
  const [avatarError, setAvatarError] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  async function load() {
    setError("");
    const prefs = await loadPreferences();
    if (!prefs) {
      setError("读取个人设置失败");
      return;
    }
    setDraft(prefs);
    setMessage("");
  }

  useEffect(() => {
    let ignore = false;
    void loadPreferences().then((prefs) => {
      if (ignore) return;
      if (!prefs) {
        setError("读取个人设置失败");
        return;
      }
      setDraft(prefs);
    });
    return () => {
      ignore = true;
    };
  }, []);

  function choose<K extends keyof Preferences>(key: K, value: Preferences[K]) {
    setDraft((current) => {
      if (!current) return current;
      const next = { ...current, [key]: value };
      if (key === "theme" || key === "palette" || key === "font") previewAppearance(next);
      return next;
    });
    setMessage("");
  }

  function applyCustomAvatar() {
    const parsed = parsePreferencePatch({ avatar: customAvatar });
    if (!parsed.ok || !parsed.value.avatar) {
      setAvatarError(parsed.ok ? "请使用一个表情作为头像" : parsed.error);
      return;
    }
    setAvatarError("");
    choose("avatar", parsed.value.avatar);
    setCustomAvatar("");
  }

  if (!draft) {
    return (
      <section className={styles.section} aria-labelledby="profile-settings">
        <h2 id="profile-settings" className={styles.title}>
          个人资料
        </h2>
        {error ? (
          <p className={styles.bad} role="alert">
            {error}
            <button type="button" className="ml-3 text-accent" onClick={() => void load()}>
              重新读取
            </button>
          </p>
        ) : (
          <p className={styles.help}>正在读取个人设置…</p>
        )}
      </section>
    );
  }

  return (
    <form
      className={styles.stack}
      onSubmit={async (event) => {
        event.preventDefault();
        if (saving.current) return;
        saving.current = true;
        setBusy(true);
        setError("");
        setMessage("");
        try {
          const response = await fetch("/api/preferences", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(draft),
          });
          const result: unknown = await response.json();
          if (!response.ok) {
            const failure = result as { error?: string };
            throw new Error(failure.error || "保存失败");
          }
          if (!isPreferences(result)) throw new Error("保存结果无法识别");
          applySavedPreferences(result);
          setDraft(result);
          setMessage("已保存。刷新后仍然保留。");
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : "保存失败，请重试");
        } finally {
          saving.current = false;
          setBusy(false);
        }
      }}
    >
      <section className={styles.section} aria-labelledby="profile-settings">
        <h2 id="profile-settings" className={styles.title}>
          个人资料
        </h2>
        <p className={styles.help}>显示名和表情头像只用于你的个人空间，不会改小点或其他 Dot 的名字。</p>
        <div className={styles.preview}>
          <span className={styles.previewAvatar} aria-hidden="true">
            {draft.avatar}
          </span>
          <div>
            <strong>{draft.displayName}</strong>
            <span>自托管 OpenDot</span>
          </div>
        </div>
        <label className={styles.label}>
          显示名
          <input
            className="field mt-2"
            maxLength={32}
            value={draft.displayName}
            onChange={(event) => choose("displayName", event.target.value)}
          />
        </label>
        <div className={styles.label}>表情头像</div>
        <div className={styles.avatars} role="group" aria-label="表情头像">
          {AVATARS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={styles.avatar}
              aria-pressed={draft.avatar === item.id}
              aria-label={item.label}
              onClick={() => {
                setAvatarError("");
                choose("avatar", item.id);
              }}
            >
              {item.id}
            </button>
          ))}
        </div>
        <div className={styles.custom}>
          <label className="text-sm">
            或填一个表情
            <input
              className="field mt-2"
              value={customAvatar}
              maxLength={16}
              onChange={(event) => setCustomAvatar(event.target.value)}
              placeholder="例如 🌟"
            />
          </label>
          <button type="button" className="secondary-button" onClick={applyCustomAvatar}>
            使用这个表情
          </button>
        </div>
        {avatarError ? (
          <p className={styles.bad} role="alert">
            {avatarError}
          </p>
        ) : null}
      </section>

      <section className={styles.section} aria-labelledby="appearance-settings">
        <h2 id="appearance-settings" className={styles.title}>
          外观
        </h2>
        <p className={styles.help}>主题会在页面绘制前生效。可以先预览，保存后刷新仍然保留。</p>
        <div className={styles.label}>主题</div>
        <div className={styles.choices} role="radiogroup" aria-label="主题">
          {THEMES.map((item) => (
            <label key={item.id} className={styles.choice}>
              <input
                type="radio"
                name="theme"
                value={item.id}
                checked={draft.theme === item.id}
                onChange={() => choose("theme", item.id as ThemeId)}
              />
              {item.label}
            </label>
          ))}
        </div>
        <div className={styles.label}>配色</div>
        <div className={styles.choices} role="radiogroup" aria-label="配色">
          {PALETTES.map((item) => (
            <label key={item.id} className={styles.choice}>
              <input
                type="radio"
                name="palette"
                value={item.id}
                checked={draft.palette === item.id}
                onChange={() => choose("palette", item.id as PaletteId)}
              />
              <span className={styles.swatch} data-palette={item.id} aria-hidden="true" />
              {item.label}
            </label>
          ))}
        </div>
        <div className={styles.label}>字体</div>
        <div className={styles.choices} role="radiogroup" aria-label="字体">
          {FONTS.map((item) => (
            <label key={item.id} className={styles.choice} style={{ fontFamily: `var(--font-${item.id})` }}>
              <input
                type="radio"
                name="font"
                value={item.id}
                checked={draft.font === item.id}
                onChange={() => choose("font", item.id as FontId)}
              />
              {item.label}
            </label>
          ))}
        </div>
      </section>

      <section className={styles.section} aria-labelledby="general-settings">
        <h2 id="general-settings" className={styles.title}>
          常规
        </h2>
        <p className={styles.help}>
          选择模型正在回复时，下一条消息怎么处理。这里只保存偏好，不会改变对话里的发送。
        </p>
        <div className={styles.choices} role="radiogroup" aria-label="排队或引导">
          {SEND_MODES.map((item) => (
            <label key={item.id} className={styles.choice}>
              <input
                type="radio"
                name="send-mode"
                value={item.id}
                checked={draft.sendMode === item.id}
                onChange={() => choose("sendMode", item.id as SendMode)}
              />
              {item.label}
            </label>
          ))}
        </div>
        <p className={styles.note}>{SEND_MODES.find((item) => item.id === draft.sendMode)?.detail}</p>
        <p className={styles.note}>Ctrl+Shift+Enter 临时切换留给聊天模块接入，当前不会改输入框。</p>
      </section>

      <div className={styles.actions}>
        <button className="primary-button" disabled={busy}>
          {busy ? "正在保存…" : "保存个人设置"}
        </button>
        {message ? (
          <p className={styles.ok} role="status">
            {message}
          </p>
        ) : null}
        {error ? (
          <p className={styles.bad} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </form>
  );
}
