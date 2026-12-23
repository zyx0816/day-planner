/**
 * 全天计划核心引擎（纯逻辑，无 DOM 依赖，可在 Node 中直接跑单元测试）。
 * 约定：一天里的时间统一用「从 00:00 起的分钟数」表示 —— 0 = 00:00，540 = 09:00，1440 = 24:00。
 * 所有修改操作都返回新数组，不修改传入的计划列表。
 */

export const MINUTES_PER_DAY = 1440;
export const SNAP_MINUTES = 15;
export const MIN_DURATION = 15;
export const MAX_DURATION = 1440;
export const MAX_TITLE_LENGTH = 80;
export const MAX_NOTE_LENGTH = 500;
export const MAX_BLOCKS_PER_DAY = 200;

export const CATEGORIES = {
  work: { id: 'work', label: '工作', emoji: '💼' },
  study: { id: 'study', label: '学习', emoji: '📚' },
  health: { id: 'health', label: '运动健康', emoji: '🏃' },
  life: { id: 'life', label: '生活', emoji: '🏠' },
  rest: { id: 'rest', label: '休息', emoji: '☕' },
  other: { id: 'other', label: '其他', emoji: '📌' },
};

export const CATEGORY_ORDER = ['work', 'study', 'health', 'life', 'rest', 'other'];
export const DEFAULT_CATEGORY = 'work';

/* ---------- 基础工具 ---------- */

export function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** 把分钟数吸附到 15 分钟刻度（0 ~ 1440） */
export function snapMinutes(minutes) {
  const value = Number.isFinite(minutes) ? minutes : 0;
  return clamp(Math.round(value / SNAP_MINUTES) * SNAP_MINUTES, 0, MINUTES_PER_DAY);
}

/** 540 -> "09:00"，1440 -> "24:00" */
export function minutesToLabel(minutes) {
  const safe = clamp(Math.round(Number.isFinite(minutes) ? minutes : 0), 0, MINUTES_PER_DAY);
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

/** "09:30" -> 570；非法输入返回 null */
export function labelToMinutes(label) {
  if (typeof label !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(label.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
  return hours * 60 + mins;
}

/** 90 -> "1 小时 30 分钟"；45 -> "45 分钟"；120 -> "2 小时" */
export function formatDuration(minutes) {
  const total = Math.max(0, Math.round(Number.isFinite(minutes) ? minutes : 0));
  if (total === 0) return '0 分钟';
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (hours === 0) return `${mins} 分钟`;
  if (mins === 0) return `${hours} 小时`;
  return `${hours} 小时 ${mins} 分钟`;
}

/** 计划块的时间区间文案："09:00 – 10:30" */
export function formatRange(block) {
  if (!block) return '';
  return `${minutesToLabel(block.start)} – ${minutesToLabel(block.start + block.duration)}`;
}

/* ---------- 日期工具（全部按本地时区，避免跨时区偏移） ---------- */

const pad2 = (value) => String(value).padStart(2, '0');

export function dateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function isValidDateKey(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const [year, month, day] = key.split('-').map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** "2026-12-23" -> 本地时间当天 00:00 的 Date；非法返回 null */
export function parseDateKey(key) {
  if (!isValidDateKey(key)) return null;
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function addDays(key, delta) {
  const date = parseDateKey(key);
  if (!date) return '';
  date.setDate(date.getDate() + delta);
  return dateKey(date);
}

export function todayKey(now = new Date()) {
  return dateKey(now);
}

export const WEEKDAY_LABELS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

export function weekdayLabel(key) {
  const date = parseDateKey(key);
  return date ? WEEKDAY_LABELS[date.getDay()] : '';
}

/** "12月23日 星期二" */
export function formatDateLabel(key) {
  const date = parseDateKey(key);
  if (!date) return '';
  return `${date.getMonth() + 1}月${date.getDate()}日 ${weekdayLabel(key)}`;
}

/** "12月24日"（用于提示文案） */
export function formatMonthDay(key) {
  const date = parseDateKey(key);
  return date ? `${date.getMonth() + 1}月${date.getDate()}日` : '';
}

/* ---------- 计划块模型 ---------- */

let idCounter = 0;

/** 生成不重复的计划块 id（时间戳 + 自增序号，本地单机足够用） */
export function nextBlockId() {
  idCounter += 1;
  return `b-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

/** 把任意来源（用户手改、旧版本、导入文件）的计划块清洗成合法对象；无效返回 null */
export function sanitizeBlock(raw, idGenerator = nextBlockId) {
  if (!raw || typeof raw !== 'object') return null;
  const startRaw = Number(raw.start);
  if (!Number.isFinite(startRaw)) return null;

  const start = clamp(Math.round(startRaw), 0, MINUTES_PER_DAY - MIN_DURATION);
  const durationRaw = Number(raw.duration);
  const duration = clamp(
    Number.isFinite(durationRaw) ? Math.round(durationRaw) : 60,
    MIN_DURATION,
    MINUTES_PER_DAY - start
  );
  const category = CATEGORY_ORDER.includes(raw.category) ? raw.category : DEFAULT_CATEGORY;
  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, MAX_TITLE_LENGTH) : '';
  const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, MAX_NOTE_LENGTH) : '';
  const rawId = typeof raw.id === 'string' ? raw.id.trim().slice(0, 64) : '';

  return {
    id: rawId || idGenerator(),
    title: title || '未命名计划',
    start,
    duration,
    category,
    done: raw.done === true,
    note,
  };
}

/** 新建计划块：缺省 09:00 开始、60 分钟、未完成 */
export function createBlock(input = {}, idGenerator = nextBlockId) {
  const startMaybe = Number(input.start);
  const durationMaybe = Number(input.duration);
  return sanitizeBlock(
    {
      id: typeof input.id === 'string' && input.id ? input.id : idGenerator(),
      title: input.title,
      start: Number.isFinite(startMaybe) ? startMaybe : 9 * 60,
      duration: Number.isFinite(durationMaybe) ? durationMaybe : 60,
      category: input.category,
      done: input.done === true,
      note: input.note,
    },
    idGenerator
  );
}

/** 清洗一整天的计划列表：丢弃非法项、修正重复 id、限制数量 */
export function sanitizeBlocks(list, idGenerator = nextBlockId) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const result = [];
  for (const raw of list) {
    if (result.length >= MAX_BLOCKS_PER_DAY) break;
    const block = sanitizeBlock(raw, idGenerator);
    if (!block) continue;
    if (seen.has(block.id)) block.id = idGenerator();
    seen.add(block.id);
    result.push(block);
  }
  return result;
}

/** 按开始时间升序；同一时间开始的，时间长的在前 */
export function sortBlocks(blocks) {
  return [...blocks].sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    if (a.duration !== b.duration) return b.duration - a.duration;
    return a.id.localeCompare(b.id);
  });
}

/* ---------- 计划块操作（全部返回新数组） ---------- */

export function addBlock(blocks, input, idGenerator = nextBlockId) {
  const list = Array.isArray(blocks) ? blocks : [];
  if (list.length >= MAX_BLOCKS_PER_DAY) return [...list];
  return [...list, createBlock(input, idGenerator)];
}

export function updateBlock(blocks, id, patch) {
  return blocks.map((block) => {
    if (block.id !== id) return block;
    const merged = sanitizeBlock({ ...block, ...patch, id: block.id });
    return merged || block;
  });
}

export function removeBlock(blocks, id) {
  return blocks.filter((block) => block.id !== id);
}

export function toggleDone(blocks, id) {
  return blocks.map((block) => (block.id === id ? { ...block, done: !block.done } : block));
}

/** 拖动改开始时间：吸附到 15 分钟，并保证不越过 24:00 */
export function moveBlock(blocks, id, start) {
  return blocks.map((block) => {
    if (block.id !== id) return block;
    const nextStart = clamp(snapMinutes(start), 0, MINUTES_PER_DAY - block.duration);
    return { ...block, start: nextStart };
  });
}

/** 拖动改时长：吸附到 15 分钟，最短 15 分钟，最长到 24:00 */
export function resizeBlock(blocks, id, duration) {
  return blocks.map((block) => {
    if (block.id !== id) return block;
    const raw = Number.isFinite(duration) ? duration : block.duration;
    const snapped = Math.round(raw / SNAP_MINUTES) * SNAP_MINUTES;
    const nextDuration = clamp(snapped, MIN_DURATION, MINUTES_PER_DAY - block.start);
    return { ...block, duration: nextDuration };
  });
}

/** 复制一批计划（用于「复制到其他日期」）：换新 id，并重置完成状态 */
export function cloneBlocks(blocks, idGenerator = nextBlockId) {
  return blocks.map((block) => ({
    ...block,
    id: idGenerator(),
    done: false,
  }));
}

/* ---------- 重叠与布局 ---------- */

/** 找出所有时间重叠的计划对（首尾相接不算重叠） */
export function findConflicts(blocks) {
  const sorted = sortBlocks(blocks);
  const pairs = [];
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    const aEnd = a.start + a.duration;
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      if (b.start >= aEnd) break; // 后面开始的只会更晚
      pairs.push([a.id, b.id]);
    }
  }
  return pairs;
}

/** 与给定时间段重叠的计划（编辑弹窗里提示用） */
export function findOverlaps(blocks, start, duration, ignoreId = null) {
  const end = start + duration;
  return blocks.filter(
    (block) => block.id !== ignoreId && block.start < end && start < block.start + block.duration
  );
}

/**
 * 把互相重叠的计划并排摆放：返回 [{ block, column, columns }]（按开始时间排序）。
 * columns 表示这一簇重叠计划占用的列数，UI 用 column / columns 算出左右位置。
 */
export function layoutBlocks(blocks) {
  const sorted = sortBlocks(blocks);
  const entries = [];
  let cluster = [];
  let clusterEnd = -Infinity;
  let columnEnds = [];

  const flush = () => {
    const columns = Math.max(1, ...cluster.map((entry) => entry.column + 1));
    for (const entry of cluster) entry.columns = columns;
    entries.push(...cluster);
    cluster = [];
    columnEnds = [];
    clusterEnd = -Infinity;
  };

  for (const block of sorted) {
    const end = block.start + block.duration;
    if (cluster.length > 0 && block.start >= clusterEnd) flush();

    let column = columnEnds.findIndex((columnEnd) => columnEnd <= block.start);
    if (column === -1) {
      column = columnEnds.length;
      columnEnds.push(end);
    } else {
      columnEnds[column] = end;
    }
    cluster.push({ block, column, columns: 1 });
    clusterEnd = Math.max(clusterEnd, end);
  }
  if (cluster.length > 0) flush();
  return entries;
}

/* ---------- 统计与查询 ---------- */

/** 汇总当天计划：总时长、完成情况、完成率、各分类时长 */
export function summarize(blocks) {
  const summary = {
    count: 0,
    totalMinutes: 0,
    doneCount: 0,
    doneMinutes: 0,
    remainingCount: 0,
    remainingMinutes: 0,
    completionRate: 0,
    minuteRate: 0,
    byCategory: {},
  };
  for (const id of CATEGORY_ORDER) {
    summary.byCategory[id] = { count: 0, minutes: 0, doneMinutes: 0 };
  }
  for (const block of blocks) {
    const bucket = summary.byCategory[block.category] || summary.byCategory.other;
    summary.count += 1;
    summary.totalMinutes += block.duration;
    bucket.count += 1;
    bucket.minutes += block.duration;
    if (block.done) {
      summary.doneCount += 1;
      summary.doneMinutes += block.duration;
      bucket.doneMinutes += block.duration;
    } else {
      summary.remainingCount += 1;
      summary.remainingMinutes += block.duration;
    }
  }
  summary.completionRate = summary.count === 0 ? 0 : Math.round((summary.doneCount / summary.count) * 100);
  summary.minuteRate =
    summary.totalMinutes === 0 ? 0 : Math.round((summary.doneMinutes / summary.totalMinutes) * 100);
  return summary;
}

/** 在给定时刻（分钟）正在进行中的计划 */
export function currentBlocks(blocks, minutes) {
  return blocks.filter((block) => block.start <= minutes && minutes < block.start + block.duration);
}

/** 给定时刻之后最近的计划（没有则返回 null） */
export function nextBlock(blocks, minutes) {
  return sortBlocks(blocks).find((block) => block.start > minutes) || null;
}

/* ---------- 内置模板 ---------- */

export const PRESETS = {
  workday: {
    id: 'workday',
    name: '工作日',
    description: '规律作息 + 上下午各一段深度工作 + 晚上学习与放松',
    items: [
      { title: '起床与早餐', start: 7 * 60 + 30, duration: 45, category: 'life' },
      { title: '深度工作 ①', start: 9 * 60, duration: 90, category: 'work' },
      { title: '深度工作 ②', start: 10 * 60 + 30, duration: 90, category: 'work' },
      { title: '午餐与午休', start: 12 * 60, duration: 60, category: 'rest' },
      { title: '工作与沟通', start: 14 * 60, duration: 120, category: 'work' },
      { title: '整理与复盘', start: 16 * 60, duration: 60, category: 'work' },
      { title: '晚餐', start: 18 * 60, duration: 60, category: 'life' },
      { title: '学习 / 阅读', start: 19 * 60 + 30, duration: 90, category: 'study' },
      { title: '放松时间', start: 21 * 60 + 30, duration: 60, category: 'rest' },
      { title: '睡前准备', start: 22 * 60 + 30, duration: 60, category: 'health' },
    ],
  },
  weekend: {
    id: 'weekend',
    name: '周末',
    description: '睡到自然醒，安排运动、兴趣与家庭时间',
    items: [
      { title: '早餐', start: 8 * 60 + 30, duration: 45, category: 'life' },
      { title: '户外 / 运动', start: 9 * 60 + 30, duration: 90, category: 'health' },
      { title: '午餐', start: 12 * 60, duration: 60, category: 'rest' },
      { title: '兴趣时间', start: 14 * 60, duration: 120, category: 'life' },
      { title: '家务整理', start: 16 * 60 + 30, duration: 60, category: 'life' },
      { title: '家庭 / 社交', start: 19 * 60, duration: 120, category: 'life' },
      { title: '放松时间', start: 21 * 60 + 30, duration: 60, category: 'rest' },
    ],
  },
  study: {
    id: 'study',
    name: '学习日',
    description: '复习 → 新知识 → 练习 → 实战 → 总结的完整学习闭环',
    items: [
      { title: '复习昨天内容', start: 8 * 60, duration: 60, category: 'study' },
      { title: '新知识学习', start: 9 * 60, duration: 90, category: 'study' },
      { title: '练习巩固', start: 10 * 60 + 45, duration: 60, category: 'study' },
      { title: '项目实战', start: 13 * 60 + 30, duration: 120, category: 'study' },
      { title: '总结笔记', start: 16 * 60, duration: 60, category: 'study' },
      { title: '阅读', start: 19 * 60 + 30, duration: 60, category: 'study' },
      { title: '放松时间', start: 21 * 60 + 30, duration: 60, category: 'rest' },
      { title: '睡前准备', start: 22 * 60 + 30, duration: 60, category: 'health' },
    ],
  },
};

export const PRESET_ORDER = ['workday', 'weekend', 'study'];

/** 按模板生成一批干净的、互相不重叠的计划块 */
export function buildPresetBlocks(presetId, idGenerator = nextBlockId) {
  const preset = PRESETS[presetId];
  if (!preset) return [];
  return sanitizeBlocks(
    preset.items.map((item) => ({
      id: idGenerator(),
      title: item.title,
      start: item.start,
      duration: item.duration,
      category: item.category,
      done: false,
      note: '',
    })),
    idGenerator
  );
}
