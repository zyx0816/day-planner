/**
 * 本地存储封装：计划按日期保存在用户浏览器的 localStorage 里，
 * 不联网、不上传、无 Cookie、无追踪。
 *
 * 存储结构（day-planner:v1）：
 * {
 *   settings: { theme: null | 'light' | 'dark', lastCategory: 'work' },
 *   days: { 'YYYY-MM-DD': [ { id, title, start, duration, category, done, note } ] }
 * }
 */
import { CATEGORY_ORDER, DEFAULT_CATEGORY, isValidDateKey, sanitizeBlocks } from './planner.js';

export const STORAGE_KEY = 'day-planner:v1';
export const MAX_DAYS = 400; // 最多保留最近 400 天的计划，避免本地存储无限膨胀

/** 默认状态（每次调用都返回全新对象，避免共享引用被改脏） */
export function createDefaultState() {
  return {
    settings: {
      theme: null, // null = 跟随系统；'light' | 'dark'
      lastCategory: DEFAULT_CATEGORY,
    },
    days: {},
  };
}

export function sanitizeSettings(raw) {
  const settings = { theme: null, lastCategory: DEFAULT_CATEGORY };
  if (!raw || typeof raw !== 'object') return settings;
  if (raw.theme === 'light' || raw.theme === 'dark') settings.theme = raw.theme;
  if (CATEGORY_ORDER.includes(raw.lastCategory)) settings.lastCategory = raw.lastCategory;
  return settings;
}

/** 清洗日期表：丢弃非法日期键与空日期，只保留最近 MAX_DAYS 天 */
export function sanitizeDays(raw) {
  const days = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return days;
  const keys = Object.keys(raw)
    .filter(isValidDateKey)
    .sort()
    .slice(-MAX_DAYS);
  for (const key of keys) {
    const blocks = sanitizeBlocks(raw[key]);
    if (blocks.length > 0) days[key] = blocks;
  }
  return days;
}

/** 把任意来源（可能被用户手改坏）的数据清洗成合法状态 */
export function sanitizeState(raw) {
  const state = createDefaultState();
  if (!raw || typeof raw !== 'object') return state;
  state.settings = sanitizeSettings(raw.settings);
  state.days = sanitizeDays(raw.days);
  return state;
}

function defaultStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null; // 浏览器禁用存储时也不让应用崩掉
  }
}

/** 读取状态；存储不可用或内容损坏时回退到默认值 */
export function loadState(storage = defaultStorage()) {
  if (!storage) return createDefaultState();
  try {
    const text = storage.getItem(STORAGE_KEY);
    if (!text) return createDefaultState();
    return sanitizeState(JSON.parse(text));
  } catch {
    return createDefaultState();
  }
}

/** 写入状态；失败（如隐私模式配额为 0）只返回 false，不抛异常 */
export function saveState(state, storage = defaultStorage()) {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

/** 导出为 JSON 文本（用于备份 / 迁移） */
export function exportData(state, now = new Date()) {
  const safe = sanitizeState(state);
  return JSON.stringify(
    {
      app: 'day-planner',
      version: 1,
      exportedAt: now.toISOString(),
      settings: safe.settings,
      days: safe.days,
    },
    null,
    2
  );
}

/**
 * 导入 JSON 文本并合并到当前状态：
 * - 同一天的计划以导入文件为准，其余日期保留本地数据；
 * - theme 等设置仅在导入文件里合法时才覆盖；
 * - 返回 { ok, state, importedDays } 或 { ok: false, error, state, importedDays: 0 }。
 */
export function importState(current, text) {
  const base = sanitizeState(current);
  let raw = null;
  try {
    raw = typeof text === 'string' ? JSON.parse(text) : text;
  } catch {
    return { ok: false, error: '文件不是有效的 JSON', state: base, importedDays: 0 };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !raw.days || typeof raw.days !== 'object' || Array.isArray(raw.days)) {
    return { ok: false, error: '文件中缺少 days 计划数据', state: base, importedDays: 0 };
  }

  const incoming = sanitizeDays(raw.days);
  const importedKeys = Object.keys(incoming);
  if (importedKeys.length === 0) {
    return { ok: false, error: '文件里没有可导入的计划', state: base, importedDays: 0 };
  }

  // 逐字段合并设置：导入文件里只有合法值才能覆盖本地设置
  const rawSettings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const mergedSettings = {
    theme:
      rawSettings.theme === 'light' || rawSettings.theme === 'dark' ? rawSettings.theme : base.settings.theme,
    lastCategory: CATEGORY_ORDER.includes(rawSettings.lastCategory)
      ? rawSettings.lastCategory
      : base.settings.lastCategory,
  };
  const mergedDays = { ...base.days, ...incoming };
  return {
    ok: true,
    state: { settings: mergedSettings, days: sanitizeDays(mergedDays) },
    importedDays: importedKeys.length,
  };
}
