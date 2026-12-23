import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY,
  MAX_DAYS,
  createDefaultState,
  sanitizeSettings,
  sanitizeDays,
  sanitizeState,
  loadState,
  saveState,
  exportData,
  importState,
} from '../src/storage.js';
import { addDays } from '../src/planner.js';

/** 内存版 localStorage 替身（Node 环境没有 localStorage） */
function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    dump() {
      return Object.fromEntries(map);
    },
  };
}

function block(overrides = {}) {
  return {
    id: overrides.id || 'b1',
    title: '写代码',
    start: 540,
    duration: 60,
    category: 'work',
    done: false,
    note: '',
    ...overrides,
  };
}

test('createDefaultState 每次返回全新对象', () => {
  const a = createDefaultState();
  const b = createDefaultState();
  assert.deepEqual(a, { settings: { theme: null, lastCategory: 'work' }, days: {} });
  a.settings.theme = 'dark';
  a.settings.lastCategory = 'study';
  a.days['2026-12-23'] = [block()];
  assert.equal(b.settings.theme, null);
  assert.equal(b.settings.lastCategory, 'work');
  assert.deepEqual(b.days, {});
});

test('saveState / loadState 往返一致', () => {
  const storage = fakeStorage();
  const state = createDefaultState();
  state.settings.theme = 'dark';
  state.settings.lastCategory = 'health';
  state.days['2026-12-23'] = [block({ id: 'b1' }), block({ id: 'b2', start: 600, title: '开会', category: 'work' })];
  state.days['2026-12-24'] = [block({ id: 'b3', title: '休息', category: 'rest', done: true })];

  assert.equal(saveState(state, storage), true);
  assert.ok(storage.getItem(STORAGE_KEY));
  assert.deepEqual(loadState(storage), state);
});

test('loadState：无数据 / 损坏 JSON / 存储不可用时回退默认值', () => {
  assert.deepEqual(loadState(fakeStorage()), createDefaultState());
  assert.deepEqual(loadState(fakeStorage({ [STORAGE_KEY]: '{broken json' })), createDefaultState());
  assert.deepEqual(loadState(null), createDefaultState());
  assert.deepEqual(loadState(), createDefaultState()); // Node 里没有 localStorage

  const throwing = {
    getItem() {
      throw new Error('denied');
    },
  };
  assert.deepEqual(loadState(throwing), createDefaultState());
});

test('saveState：写入失败时返回 false 而不抛异常', () => {
  const broken = {
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };
  assert.equal(saveState(createDefaultState(), broken), false);
  assert.equal(saveState(createDefaultState(), null), false);
});

test('sanitizeSettings 清洗非法设置', () => {
  assert.deepEqual(sanitizeSettings(null), { theme: null, lastCategory: 'work' });
  assert.deepEqual(sanitizeSettings('x'), { theme: null, lastCategory: 'work' });
  assert.deepEqual(sanitizeSettings({ theme: 'dark', lastCategory: 'study' }), {
    theme: 'dark',
    lastCategory: 'study',
  });
  assert.deepEqual(sanitizeSettings({ theme: 'blue', lastCategory: 'nightmare' }), {
    theme: null,
    lastCategory: 'work',
  });
});

test('sanitizeDays：丢弃非法日期、丢弃空日期、清洗计划块', () => {
  const cleaned = sanitizeDays({
    '2026-12-23': [
      { id: 'a', start: 540, duration: 60, title: 'A' },
      { id: 'b', start: 'oops' },
      null,
    ],
    '2026-12-24': [],
    '2026-02-30': [{ id: 'x', start: 0, duration: 15, title: '不存在的日期' }],
    'not-a-date': [{ id: 'y', start: 0, duration: 15, title: '无效键' }],
    '2026-12-25': 'oops',
  });
  assert.deepEqual(Object.keys(cleaned), ['2026-12-23']);
  assert.equal(cleaned['2026-12-23'].length, 1);
  assert.equal(cleaned['2026-12-23'][0].title, 'A');

  assert.deepEqual(sanitizeDays(null), {});
  assert.deepEqual(sanitizeDays([]), {});
  assert.deepEqual(sanitizeDays('x'), {});
});

test('sanitizeDays 最多保留最近 MAX_DAYS 天', () => {
  const raw = {};
  const total = MAX_DAYS + 12;
  let key = '2024-01-01';
  const keys = [];
  for (let i = 0; i < total; i++) {
    raw[key] = [block({ id: `b-${i}` })];
    keys.push(key);
    key = addDays(key, 1);
  }
  const cleaned = sanitizeDays(raw);
  const kept = Object.keys(cleaned);
  assert.equal(kept.length, MAX_DAYS);
  assert.equal(kept[0], keys[12], '应丢弃最早的 12 天');
  assert.equal(kept[kept.length - 1], keys[keys.length - 1]);
});

test('sanitizeState 处理任意脏数据', () => {
  assert.deepEqual(sanitizeState(null), createDefaultState());
  assert.deepEqual(sanitizeState('garbage'), createDefaultState());
  assert.deepEqual(sanitizeState([]), createDefaultState());

  const cleaned = sanitizeState({
    settings: { theme: 'blue', lastCategory: 'nightmare' },
    days: {
      '2026-12-23': [{ id: 'a', start: 540, duration: 60, title: 'A', category: 'nope' }],
    },
  });
  assert.deepEqual(cleaned.settings, { theme: null, lastCategory: 'work' });
  assert.equal(cleaned.days['2026-12-23'][0].category, 'work');
});

test('exportData 产出带元信息的 JSON 文本', () => {
  const state = createDefaultState();
  state.settings.theme = 'dark';
  state.days['2026-12-23'] = [block({ id: 'a' })];
  const text = exportData(state, new Date('2026-12-23T10:00:00.000Z'));
  const parsed = JSON.parse(text);
  assert.equal(parsed.app, 'day-planner');
  assert.equal(parsed.version, 1);
  assert.equal(parsed.exportedAt, '2026-12-23T10:00:00.000Z');
  assert.deepEqual(parsed.settings, { theme: 'dark', lastCategory: 'work' });
  assert.equal(parsed.days['2026-12-23'].length, 1);

  // 导出 → 导入应完整还原
  const result = importState(createDefaultState(), text);
  assert.equal(result.ok, true);
  assert.deepEqual(result.state, state);
  assert.equal(result.importedDays, 1);
});

test('importState 拒绝无效文件并给出原因', () => {
  const current = createDefaultState();

  let res = importState(current, '{broken');
  assert.equal(res.ok, false);
  assert.equal(res.error, '文件不是有效的 JSON');
  assert.equal(res.importedDays, 0);
  assert.deepEqual(res.state, current);

  res = importState(current, '[]');
  assert.equal(res.ok, false);
  assert.equal(res.error, '文件中缺少 days 计划数据');

  res = importState(current, JSON.stringify({ days: [] }));
  assert.equal(res.ok, false);

  res = importState(current, JSON.stringify({ days: { 'not-a-date': [block()], '2026-12-23': [] } }));
  assert.equal(res.ok, false);
  assert.equal(res.error, '文件里没有可导入的计划');
});

test('importState 合并：导入的日期覆盖同一天，其他日期保留', () => {
  const current = createDefaultState();
  current.settings.theme = 'dark';
  current.days['2026-12-23'] = [block({ id: 'old', title: '旧计划' })];
  current.days['2026-12-24'] = [block({ id: 'keep', title: '保留的计划' })];

  const incoming = JSON.stringify({
    settings: { theme: 'light', lastCategory: 'study' },
    days: {
      '2026-12-23': [block({ id: 'new1', title: '导入的计划' })],
      '2026-12-25': [block({ id: 'new2', title: '新日期的计划' })],
      '2026-02-30': [block({ id: 'bad', title: '无效日期' })],
    },
  });

  const result = importState(current, incoming);
  assert.equal(result.ok, true);
  assert.equal(result.importedDays, 2);
  assert.equal(result.state.settings.theme, 'light');
  assert.equal(result.state.settings.lastCategory, 'study');
  assert.deepEqual(result.state.days['2026-12-23'].map((b) => b.title), ['导入的计划']);
  assert.deepEqual(result.state.days['2026-12-24'].map((b) => b.title), ['保留的计划']);
  assert.equal(result.state.days['2026-12-25'].length, 1);
  assert.equal('2026-02-30' in result.state.days, false);
  assert.equal(current.days['2026-12-23'][0].title, '旧计划', '原状态不应被修改');
});

test('importState 忽略非法的设置字段', () => {
  const current = createDefaultState();
  current.settings.theme = 'dark';
  current.settings.lastCategory = 'rest';
  const result = importState(
    current,
    JSON.stringify({ settings: { theme: 'blue' }, days: { '2026-12-23': [block()] } })
  );
  assert.equal(result.ok, true);
  assert.equal(result.state.settings.theme, 'dark', '非法主题不应覆盖本地设置');
  assert.equal(result.state.settings.lastCategory, 'rest');
});
