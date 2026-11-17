export const SCHEDULE_LIMIT = 100;
export const PHRASE_MAX = 200;
export const ACTION_MAX = 200;
export const CRON_MAX = 80;
export const CATCH_UP_LIMIT = 8;
export const APPROVAL_LIMIT = 200;
export const INTERVAL_MIN_MS = 60_000;
export const INTERVAL_MAX_MS = 366 * 24 * 60 * 60 * 1000;
export const ONCE_MAX_AHEAD_MS = 10 * 366 * 24 * 60 * 60 * 1000;

export const SCHEDULE_KINDS = ["cron", "interval", "once"] as const;
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number];

export const SCHEDULE_DESCRIPTION =
  "用一句话创建，也可以指定 cron、固定间隔或单次。时间按这台服务器的本地时间。到点如果会写入、发送、删除或成稿，会改成待批准，不会直接执行。";

export const SCHEDULE_EMPTY =
  "还没有定时任务。试着写「每天下午3点提醒我喝水」，或「每隔30分钟检查收件箱」。";

export const SCHEDULE_APPROVAL_NOTE =
  "审批卡片还没接入，这里不能批准或拒绝。到点的副作用只记成待批准，不会直接执行。";

export const SCHEDULE_APPROVAL_EMPTY =
  "还没有因为定时任务产生的待批准。写入、发送、删除或成稿的任务到点后会出现在这里，也会进入收件箱。现在不能批准或拒绝。";

export const SIDE_EFFECT_RULE =
  "写入、写成、发送、删除、成稿，以及保存、上传、覆盖、提交，都算副作用。提醒和检查不会外发。";

const CONTROL = /[\u0000-\u001f\u007f\u2028\u2029]/;
const SIDE_EFFECT =
  /写入|写到|写成|写进|写文件|写一份|写好|成稿|定稿|发送|发出|发邮件|发消息|发给|删除|删掉|删去|覆盖|上传|提交|保存/;

const DIGIT: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

const WEEKDAY: Record<string, number> = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

export type ScheduleDraft = {
  phrase: string;
  kind: ScheduleKind;
  cron: string | null;
  intervalMs: number | null;
  runAt: number | null;
  action: string;
  sideEffect: boolean;
};

export type Schedule = ScheduleDraft & {
  id: string;
  enabled: boolean;
  nextRunAt: number;
  lastRunAt: number | null;
  lastOutcome: "reminder" | "approval" | null;
  lastDueAt: number | null;
  createdAt: number;
  updatedAt: number;
};

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

type CronField = { any: boolean; values: Set<number> };
type CronParts = {
  minute: CronField;
  hour: CronField;
  dom: CronField;
  month: CronField;
  dow: CronField;
};

export function isScheduleKind(value: string): value is ScheduleKind {
  return (SCHEDULE_KINDS as readonly string[]).includes(value);
}

export function isScheduleId(value: string) {
  return /^sch_[a-f0-9]{16}$/.test(value);
}

export function isApprovalId(value: string) {
  return /^ap_[a-f0-9]{16}$/.test(value);
}

export function hasSideEffect(text: string) {
  return SIDE_EFFECT.test(text);
}

export function formatTimestamp(ms: number) {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatInterval(ms: number) {
  if (ms % 86_400_000 === 0) return `${ms / 86_400_000} 天`;
  if (ms % 3_600_000 === 0) return `${ms / 3_600_000} 小时`;
  if (ms % 60_000 === 0) return `${ms / 60_000} 分钟`;
  return `${Math.round(ms / 60_000)} 分钟`;
}

export function describeRule(
  schedule: Pick<ScheduleDraft, "kind" | "cron" | "intervalMs" | "runAt">,
) {
  if (schedule.kind === "interval" && schedule.intervalMs) return `每隔 ${formatInterval(schedule.intervalMs)}`;
  if (schedule.kind === "once" && schedule.runAt) return `单次 ${formatTimestamp(schedule.runAt)}`;
  return `cron ${schedule.cron ?? ""}`.trim();
}

export function parseScheduleAction(
  input: unknown,
): ParseResult<{ action: "enable" } | { action: "disable" } | { action: "delete" }> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "定时任务操作格式不正确" };
  }
  const action = (input as { action?: unknown }).action;
  if (action === "enable" || action === "disable" || action === "delete") {
    return { ok: true, value: { action } };
  }
  return { ok: false, error: "无法识别的定时任务操作" };
}

export function parseScheduleInput(input: unknown, now = Date.now()): ParseResult<ScheduleDraft> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "定时任务格式不正确" };
  }
  const value = input as Record<string, unknown>;
  const structured =
    value.kind !== undefined ||
    value.cron !== undefined ||
    value.every !== undefined ||
    value.intervalMs !== undefined ||
    value.runAt !== undefined;
  if (!structured) {
    if (typeof value.phrase !== "string") return { ok: false, error: "请用一句话写下时间和要做的事" };
    return parseSchedulePhrase(value.phrase, now);
  }
  return parseStructured(value, now);
}

export function parseSchedulePhrase(phrase: string, now = Date.now()): ParseResult<ScheduleDraft> {
  const text = phrase.trim();
  if (!text) return { ok: false, error: "请用一句话写下时间和要做的事" };
  if (text.length > PHRASE_MAX) return { ok: false, error: `一句话请控制在 ${PHRASE_MAX} 个字以内` };
  if (CONTROL.test(text)) return { ok: false, error: "这句话不能包含换行或控制字符" };

  const cron = text.match(/^(?:用\s*)?cron\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(.+)$/i);
  if (cron) {
    return finish(text, cron[6] ?? "", {
      kind: "cron",
      cron: `${cron[1]} ${cron[2]} ${cron[3]} ${cron[4]} ${cron[5]}`,
      intervalMs: null,
      runAt: null,
    }, now);
  }

  const absolute = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})\s+(.+)$/);
  if (absolute) {
    const runAt = localStamp(
      Number(absolute[1]),
      Number(absolute[2]),
      Number(absolute[3]),
      Number(absolute[4]),
      Number(absolute[5]),
    );
    if (runAt === null) return { ok: false, error: "这个日期或时间不正确" };
    return finish(text, absolute[6] ?? "", { kind: "once", cron: null, intervalMs: null, runAt }, now);
  }

  const interval = text.match(/^每隔\s*(\d+|[零〇一二两三四五六七八九十]+)\s*(分钟|小时|天)\s*(.+)$/);
  if (interval) {
    const count = parseNumber(interval[1] ?? "");
    const unit = interval[2];
    if (count === null || count <= 0) return { ok: false, error: "间隔需要是大于 0 的数字" };
    const intervalMs =
      unit === "天" ? count * 86_400_000 : unit === "小时" ? count * 3_600_000 : count * 60_000;
    return finish(text, interval[3] ?? "", { kind: "interval", cron: null, intervalMs, runAt: null }, now);
  }

  const hourly = text.match(/^每小时\s*(.+)$/);
  if (hourly) {
    return finish(text, hourly[1] ?? "", {
      kind: "interval",
      cron: null,
      intervalMs: 3_600_000,
      runAt: null,
    }, now);
  }

  const workday = text.match(/^每个工作日\s*(.+)$/);
  if (workday) return phraseWithTime(text, workday[1] ?? "", "1-5", null, now);
  const weekend = text.match(/^每周末\s*(.+)$/);
  if (weekend) return phraseWithTime(text, weekend[1] ?? "", "0,6", null, now);
  const weekly = text.match(/^每周([一二三四五六日天])\s*(.+)$/);
  if (weekly) return phraseWithTime(text, weekly[2] ?? "", String(WEEKDAY[weekly[1] ?? ""] ?? ""), null, now);
  const daily = text.match(/^(?:每天|每日)\s*(.+)$/);
  if (daily) return phraseWithTime(text, daily[1] ?? "", "*", null, now);

  const relative = text.match(/^(今天|明天|后天)\s*(.+)$/);
  if (relative) {
    const offset = relative[1] === "今天" ? 0 : relative[1] === "明天" ? 1 : 2;
    const day = new Date(now);
    day.setDate(day.getDate() + offset);
    return phraseWithTime(text, relative[2] ?? "", null, day, now);
  }

  return {
    ok: false,
    error:
      "这句话还认不出来。可以写成「每天下午3点提醒我喝水」「每隔30分钟检查收件箱」或「明天下午5点发送周报」，也可以改用 cron、固定间隔或单次。",
  };
}

function phraseWithTime(
  phrase: string,
  rest: string,
  dow: string | null,
  day: Date | null,
  now: number,
): ParseResult<ScheduleDraft> {
  const time = takeTime(rest);
  if (!time) return { ok: false, error: "请在日期后面写上几点，例如下午3点或 09:00" };
  const clock = applyMeridiem(time.hour, time.minute, time.meridiem);
  if (!clock) return { ok: false, error: "这个时间不正确" };
  if (day) {
    const runAt = localStamp(day.getFullYear(), day.getMonth() + 1, day.getDate(), clock.hour, clock.minute);
    if (runAt === null) return { ok: false, error: "这个时间不正确" };
    return finish(phrase, time.rest, { kind: "once", cron: null, intervalMs: null, runAt }, now);
  }
  const cron = `${clock.minute} ${clock.hour} * * ${dow}`;
  return finish(phrase, time.rest, { kind: "cron", cron, intervalMs: null, runAt: null }, now);
}

function parseStructured(value: Record<string, unknown>, now: number): ParseResult<ScheduleDraft> {
  if (typeof value.kind !== "string" || !isScheduleKind(value.kind)) {
    return { ok: false, error: "请选择 cron、固定间隔或单次" };
  }
  const action = readPlain(value.action, "要做的事", ACTION_MAX);
  if (!action.ok) return action;
  const phrase = value.phrase === undefined ? action : readPlain(value.phrase, "名称", PHRASE_MAX);
  if (!phrase.ok) return phrase;
  if (value.kind === "cron") {
    const cron = readPlain(value.cron, "cron", CRON_MAX);
    if (!cron.ok) return cron;
    return finish(phrase.value, action.value, { kind: "cron", cron: cron.value, intervalMs: null, runAt: null }, now);
  }
  if (value.kind === "interval") {
    const intervalMs = readInterval(value.every, value.unit);
    if (!intervalMs.ok) return intervalMs;
    return finish(phrase.value, action.value, {
      kind: "interval",
      cron: null,
      intervalMs: intervalMs.value,
      runAt: null,
    }, now);
  }
  const runAt = readRunAt(value.runAt);
  if (!runAt.ok) return runAt;
  return finish(phrase.value, action.value, { kind: "once", cron: null, intervalMs: null, runAt: runAt.value }, now);
}

function finish(
  phrase: string,
  action: string,
  timing: Pick<ScheduleDraft, "kind" | "cron" | "intervalMs" | "runAt">,
  now: number,
): ParseResult<ScheduleDraft> {
  const task = readPlain(action, "要做的事", ACTION_MAX);
  if (!task.ok) return task;
  const name = readPlain(phrase, "名称", PHRASE_MAX);
  if (!name.ok) return name;
  if (timing.kind === "cron") {
    if (!timing.cron || !parseCron(timing.cron)) return { ok: false, error: "请使用五段 cron：分 时 日 月 周" };
    if (nextCron(timing.cron, now) === null) return { ok: false, error: "这个 cron 在一年内没有下一次" };
  }
  if (timing.kind === "interval") {
    if (
      timing.intervalMs === null ||
      !Number.isSafeInteger(timing.intervalMs) ||
      timing.intervalMs < INTERVAL_MIN_MS ||
      timing.intervalMs > INTERVAL_MAX_MS
    ) {
      return { ok: false, error: "固定间隔需要在 1 分钟到 366 天之间" };
    }
  }
  if (timing.kind === "once") {
    if (timing.runAt === null || !Number.isSafeInteger(timing.runAt)) {
      return { ok: false, error: "请填写单次执行的时间" };
    }
    if (timing.runAt <= now) return { ok: false, error: "这个时间已经过了，请换一个还没到的时间" };
    if (timing.runAt > now + ONCE_MAX_AHEAD_MS) return { ok: false, error: "单次时间不能晚于十年后" };
  }
  return {
    ok: true,
    value: {
      phrase: name.value,
      action: task.value,
      sideEffect: hasSideEffect(`${name.value}\n${task.value}`),
      ...timing,
    },
  };
}

export function initialNextRun(draft: ScheduleDraft, now: number) {
  if (draft.kind === "once") return draft.runAt ?? now;
  if (draft.kind === "interval") return now + (draft.intervalMs ?? INTERVAL_MIN_MS);
  return nextCron(draft.cron ?? "", now) ?? now;
}

export function nextAfter(draft: Pick<ScheduleDraft, "kind" | "cron" | "intervalMs">, dueAt: number) {
  if (draft.kind === "once") return null;
  if (draft.kind === "interval") return dueAt + (draft.intervalMs ?? INTERVAL_MIN_MS);
  return nextCron(draft.cron ?? "", dueAt);
}

export function nextCron(expression: string, after: number) {
  const parts = parseCron(expression);
  if (!parts) return null;
  const cursor = new Date(after);
  cursor.setSeconds(0, 0);
  if (cursor.getTime() <= after) cursor.setMinutes(cursor.getMinutes() + 1);
  const limit = after + 366 * 24 * 60 * 60 * 1000;
  while (cursor.getTime() <= limit) {
    if (matchesCron(cursor, parts)) return cursor.getTime();
    cursor.setMinutes(cursor.getMinutes() + 1);
  }
  return null;
}

export function isValidCron(expression: string) {
  return parseCron(expression) !== null;
}

function parseCron(expression: string): CronParts | null {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5 || expression.length > CRON_MAX) return null;
  const minute = parseCronField(fields[0] ?? "", 0, 59);
  const hour = parseCronField(fields[1] ?? "", 0, 23);
  const dom = parseCronField(fields[2] ?? "", 1, 31);
  const month = parseCronField(fields[3] ?? "", 1, 12);
  const dow = parseCronField(fields[4] ?? "", 0, 7, true);
  if (!minute || !hour || !dom || !month || !dow) return null;
  if (dow.values.has(7)) {
    dow.values.delete(7);
    dow.values.add(0);
  }
  return { minute, hour, dom, month, dow };
}

function parseCronField(source: string, min: number, max: number, allowSeven = false): CronField | null {
  if (!source || source.length > 40) return null;
  if (source === "*") return { any: true, values: fill(min, max) };
  const values = new Set<number>();
  for (const part of source.split(",")) {
    const match = part.match(/^(\*|\d+-\d+|\d+)(?:\/(\d+))?$/);
    if (!match) return null;
    const step = match[2] ? Number(match[2]) : 1;
    if (!Number.isInteger(step) || step <= 0) return null;
    let start = min;
    let end = max;
    if (match[1] !== "*") {
      if (match[1]?.includes("-")) {
        const [rawStart, rawEnd] = (match[1] ?? "").split("-");
        start = Number(rawStart);
        end = Number(rawEnd);
        if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) return null;
      } else {
        start = Number(match[1]);
        end = match[2] ? max : start;
        if (!Number.isInteger(start)) return null;
      }
    }
    const upper = allowSeven && max === 7 ? 7 : max;
    if (start < min || end > upper) return null;
    if (match[1] !== "*" && !match[2] && !match[1]?.includes("-")) {
      values.add(start);
      continue;
    }
    for (let value = start; value <= end; value += step) values.add(value);
  }
  if (values.size === 0) return null;
  return { any: false, values };
}

function fill(min: number, max: number) {
  const values = new Set<number>();
  for (let value = min; value <= max; value += 1) values.add(value);
  return values;
}

function matchesCron(date: Date, parts: CronParts) {
  if (!parts.minute.values.has(date.getMinutes())) return false;
  if (!parts.hour.values.has(date.getHours())) return false;
  if (!parts.month.values.has(date.getMonth() + 1)) return false;
  const dom = parts.dom.values.has(date.getDate());
  const dow = parts.dow.values.has(date.getDay());
  if (parts.dom.any && parts.dow.any) return true;
  if (parts.dom.any) return dow;
  if (parts.dow.any) return dom;
  return dom || dow;
}

function takeTime(input: string) {
  const match = input.match(
    /^(?:(凌晨|早上|上午|中午|下午|傍晚|晚上)\s*)?(?:(\d{1,2}|[零〇一二两三四五六七八九十]{1,3})点(?:(半|一刻|三刻)|(\d{1,2}|[零〇一二两三四五六七八九十]{1,3})分)?|(\d{1,2}):(\d{2}))\s*(.*)$/,
  );
  if (!match) return null;
  let hour: number | null;
  let minute: number | null;
  if (match[5] !== undefined) {
    hour = Number(match[5]);
    minute = Number(match[6]);
  } else {
    hour = parseNumber(match[2] ?? "");
    if (match[3] === "半") minute = 30;
    else if (match[3] === "一刻") minute = 15;
    else if (match[3] === "三刻") minute = 45;
    else if (match[4] !== undefined) minute = parseNumber(match[4]);
    else minute = 0;
  }
  if (hour === null || minute === null) return null;
  return { meridiem: match[1], hour, minute, rest: (match[7] ?? "").trim() };
}

function applyMeridiem(hour: number, minute: number, meridiem?: string) {
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute < 0 || minute > 59 || hour < 0 || hour > 23) {
    return null;
  }
  if (!meridiem) return { hour, minute };
  if (hour > 12) return null;
  if (meridiem === "凌晨") {
    if (hour === 12) return { hour: 0, minute };
    if (hour > 6) return null;
    return { hour, minute };
  }
  if (meridiem === "早上" || meridiem === "上午") {
    if (hour === 12) return { hour: 0, minute };
    return { hour, minute };
  }
  if (meridiem === "中午") {
    if (hour === 12 || hour === 0) return { hour: 12, minute };
    if (hour >= 1 && hour <= 6) return { hour: hour + 12, minute };
    return { hour, minute };
  }
  if (meridiem === "晚上" && hour === 12) return { hour: 0, minute };
  if (hour === 12) return { hour: 12, minute };
  if (hour === 0) return null;
  return { hour: hour + 12, minute };
}

function parseNumber(text: string) {
  if (/^\d+$/.test(text)) {
    const value = Number(text);
    return Number.isSafeInteger(value) ? value : null;
  }
  if (!text || !/^[零〇一二两三四五六七八九十]+$/.test(text)) return null;
  if (text === "十") return 10;
  if (text.startsWith("十")) {
    const rest = text.slice(1);
    return rest.length === 1 && DIGIT[rest] !== undefined ? 10 + DIGIT[rest] : null;
  }
  if (text.endsWith("十")) {
    const head = text.slice(0, -1);
    return head.length === 1 && DIGIT[head] !== undefined ? DIGIT[head] * 10 : null;
  }
  const tens = text.indexOf("十");
  if (tens >= 0) {
    const head = text.slice(0, tens);
    const tail = text.slice(tens + 1);
    if (head.length !== 1 || tail.length !== 1) return null;
    if (DIGIT[head] === undefined || DIGIT[tail] === undefined) return null;
    return DIGIT[head] * 10 + DIGIT[tail];
  }
  return text.length === 1 && DIGIT[text] !== undefined ? DIGIT[text] : null;
}

function localStamp(year: number, month: number, day: number, hour: number, minute: number) {
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }
  const date = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute
  ) {
    return null;
  }
  return date.getTime();
}

function readInterval(every: unknown, unit: unknown): ParseResult<number> {
  if (typeof every !== "number" || !Number.isSafeInteger(every) || every <= 0) {
    return { ok: false, error: "间隔需要是大于 0 的整数" };
  }
  const unitMs = unit === "minute" ? 60_000 : unit === "hour" ? 3_600_000 : unit === "day" ? 86_400_000 : 0;
  if (!unitMs) return { ok: false, error: "间隔单位请选择分钟、小时或天" };
  const intervalMs = every * unitMs;
  if (intervalMs < INTERVAL_MIN_MS || intervalMs > INTERVAL_MAX_MS) {
    return { ok: false, error: "固定间隔需要在 1 分钟到 366 天之间" };
  }
  return { ok: true, value: intervalMs };
}

function readRunAt(value: unknown): ParseResult<number> {
  if (typeof value === "number" && Number.isSafeInteger(value)) return { ok: true, value };
  if (typeof value !== "string") return { ok: false, error: "请填写单次执行的时间" };
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/);
  if (!match) return { ok: false, error: "单次时间请写成 2026-11-18 09:00" };
  const stamp = localStamp(Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4]), Number(match[5]));
  if (stamp === null) return { ok: false, error: "这个日期或时间不正确" };
  return { ok: true, value: stamp };
}

function readPlain(
  value: unknown,
  label: string,
  max: number,
): ParseResult<string> {
  if (typeof value !== "string") return { ok: false, error: `${label}格式不正确` };
  const text = value.trim();
  if (!text) return { ok: false, error: `请填写${label}` };
  if (text.length > max) return { ok: false, error: `${label}请控制在 ${max} 个字以内` };
  if (CONTROL.test(text)) return { ok: false, error: `${label}不能包含换行或控制字符` };
  return { ok: true, value: text };
}
