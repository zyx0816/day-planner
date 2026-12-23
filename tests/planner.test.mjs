import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MINUTES_PER_DAY,
  SNAP_MINUTES,
  MIN_DURATION,
  MAX_TITLE_LENGTH,
  MAX_BLOCKS_PER_DAY,
  CATEGORIES,
  CATEGORY_ORDER,
  DEFAULT_CATEGORY,
  PRESETS,
  PRESET_ORDER,
  clamp,
  snapMinutes,
  minutesToLabel,
  labelToMinutes,
  formatDuration,
  formatRange,
  dateKey,
  isValidDateKey,
  parseDateKey,
  addDays,
  todayKey,
  weekdayLabel,
  formatDateLabel,
  formatMonthDay,
  sanitizeBlock,
  createBlock,
  sanitizeBlocks,
  sortBlocks,
  addBlock,
  updateBlock,
  removeBlock,
  toggleDone,
  moveBlock,
  resizeBlock,
  cloneBlocks,
  findConflicts,
  findOverlaps,
  layoutBlocks,
  summarize,
  currentBlocks,
  nextBlock,
  buildPresetBlocks,
} from '../src/planner.js';

/** 可预测的 id 生成器，方便断言 */
function idGen(prefix = 'id') {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

function block(overrides = {}) {
  return {
    id: overrides.id || 'b1',
    title: '写代码',
    start: 9 * 60,
    duration: 60,
    category: 'work',
    done: false,
    note: '',
    ...overrides,
  };
}

/* ---------- 时间换算 ---------- */

test('clamp / snapMinutes：边界与 15 分钟吸附', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(99, 0, 10), 10);
  assert.equal(clamp(NaN, 4, 10), 4);

  assert.equal(snapMinutes(0), 0);
  assert.equal(snapMinutes(7), 0);
  assert.equal(snapMinutes(8), 15);
  assert.equal(snapMinutes(547), 540);
  assert.equal(snapMinutes(553), 555);
  assert.equal(snapMinutes(-30), 0);
  assert.equal(snapMinutes(9999), MINUTES_PER_DAY);
  assert.equal(snapMinutes(NaN), 0);
  assert.equal(SNAP_MINUTES, 15);
  assert.equal(MINUTES_PER_DAY, 1440);
});

test('minutesToLabel / labelToMinutes 互转与非法输入', () => {
  assert.equal(minutesToLabel(0), '00:00');
  assert.equal(minutesToLabel(540), '09:00');
  assert.equal(minutesToLabel(9 * 60 + 5), '09:05');
  assert.equal(minutesToLabel(1439), '23:59');
  assert.equal(minutesToLabel(1440), '24:00');
  assert.equal(minutesToLabel(-50), '00:00');
  assert.equal(minutesToLabel(9999), '24:00');

  assert.equal(labelToMinutes('09:00'), 540);
  assert.equal(labelToMinutes('9:05'), 545);
  assert.equal(labelToMinutes(' 23:59 '), 1439);
  assert.equal(labelToMinutes('00:00'), 0);
  assert.equal(labelToMinutes('24:00'), null);
  assert.equal(labelToMinutes('12:60'), null);
  assert.equal(labelToMinutes('abc'), null);
  assert.equal(labelToMinutes(''), null);
  assert.equal(labelToMinutes(null), null);
  assert.equal(labelToMinutes(540), null);
});

test('formatDuration / formatRange 文案正确', () => {
  assert.equal(formatDuration(0), '0 分钟');
  assert.equal(formatDuration(45), '45 分钟');
  assert.equal(formatDuration(60), '1 小时');
  assert.equal(formatDuration(90), '1 小时 30 分钟');
  assert.equal(formatDuration(120), '2 小时');
  assert.equal(formatDuration(735), '12 小时 15 分钟');
  assert.equal(formatDuration(-10), '0 分钟');
  assert.equal(formatDuration(NaN), '0 分钟');

  assert.equal(formatRange(block({ start: 540, duration: 90 })), '09:00 – 10:30');
  assert.equal(formatRange(null), '');
});

/* ---------- 日期工具 ---------- */

test('dateKey / todayKey 使用本地时区', () => {
  assert.equal(dateKey(new Date(2026, 11, 23, 23, 30)), '2026-12-23');
  assert.equal(dateKey(new Date(2026, 0, 5, 0, 1)), '2026-01-05');
  assert.equal(dateKey(new Date(2026, 0, 5).getTime()), '2026-01-05');
  assert.equal(dateKey(new Date('invalid')), '');
  assert.equal(todayKey(new Date(2027, 6, 1, 12)), '2027-07-01');
});

test('isValidDateKey / parseDateKey 拒绝不存在的日期', () => {
  assert.equal(isValidDateKey('2026-12-23'), true);
  assert.equal(isValidDateKey('2028-02-29'), true);
  assert.equal(isValidDateKey('2026-02-29'), false);
  assert.equal(isValidDateKey('2026-02-30'), false);
  assert.equal(isValidDateKey('2026-13-01'), false);
  assert.equal(isValidDateKey('2026-00-10'), false);
  assert.equal(isValidDateKey('2026-1-1'), false);
  assert.equal(isValidDateKey('2026/01/01'), false);
  assert.equal(isValidDateKey(''), false);
  assert.equal(isValidDateKey(null), false);
  assert.equal(isValidDateKey(20261223), false);

  const parsed = parseDateKey('2026-12-23');
  assert.ok(parsed instanceof Date);
  assert.equal(parsed.getFullYear(), 2026);
  assert.equal(parsed.getMonth(), 11);
  assert.equal(parsed.getDate(), 23);
  assert.equal(parsed.getHours(), 0);
  assert.equal(parseDateKey('bad'), null);
});

test('addDays 正确跨月、跨年、闰年', () => {
  assert.equal(addDays('2026-12-23', 1), '2026-12-24');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2028-03-01', -1), '2028-02-29');
  assert.equal(addDays('2026-12-23', 0), '2026-12-23');
  assert.equal(addDays('2026-12-23', -30), '2026-11-23');
  assert.equal(addDays('bad', 1), '');
});

test('weekdayLabel / formatDateLabel / formatMonthDay', () => {
  assert.equal(weekdayLabel('2026-12-23'), '星期三');
  assert.equal(weekdayLabel('2026-12-20'), '星期日');
  assert.equal(formatDateLabel('2026-12-23'), '12月23日 星期三');
  assert.equal(formatMonthDay('2026-12-24'), '12月24日');
  assert.equal(formatDateLabel('bad'), '');
  assert.equal(formatMonthDay('bad'), '');
});

/* ---------- 计划块模型 ---------- */

test('createBlock：默认值与字段清洗', () => {
  const created = createBlock({ title: '  写代码  ', start: 540, duration: 90, category: 'work', note: ' 专注 ' });
  assert.match(created.id, /^b-/);
  assert.equal(created.title, '写代码');
  assert.equal(created.start, 540);
  assert.equal(created.duration, 90);
  assert.equal(created.category, 'work');
  assert.equal(created.done, false);
  assert.equal(created.note, '专注');

  const fallback = createBlock({ title: '', start: 'oops', duration: 'oops', category: 'nope' });
  assert.equal(fallback.title, '未命名计划');
  assert.equal(fallback.start, 9 * 60);
  assert.equal(fallback.duration, 60);
  assert.equal(fallback.category, DEFAULT_CATEGORY);

  const nearEnd = createBlock({ title: '熬夜', start: 1400, duration: 200 });
  assert.equal(nearEnd.start, 1400);
  assert.equal(nearEnd.duration, 40, '时长不能超过 24:00');

  assert.equal(createBlock({ duration: 1 }).duration, MIN_DURATION);
  assert.equal(createBlock({ start: -100 }).start, 0);
  assert.equal(createBlock({ start: 3000 }).start, MINUTES_PER_DAY - MIN_DURATION);
  assert.equal(createBlock({ done: 'yes' }).done, false, 'done 只认布尔 true');

  const custom = createBlock({ title: '带 id', start: 0, duration: 15, id: '  my-id  ' });
  assert.equal(custom.id, 'my-id');
});

test('sanitizeBlock：无效输入返回 null，超长字段被截断', () => {
  assert.equal(sanitizeBlock(null), null);
  assert.equal(sanitizeBlock('x'), null);
  assert.equal(sanitizeBlock({ title: '没有开始时间' }), null);
  assert.equal(sanitizeBlock({ start: 'abc' }), null);

  const long = sanitizeBlock({
    id: 'b1',
    start: 540,
    duration: 60,
    title: 'x'.repeat(200),
    note: 'y'.repeat(999),
    category: 'nope',
    extra: 'ignored',
  });
  assert.equal(long.title.length, MAX_TITLE_LENGTH);
  assert.equal(long.note.length, 500);
  assert.equal(long.category, DEFAULT_CATEGORY);
  assert.equal('extra' in long, false);
});

test('sanitizeBlocks：丢弃非法项、修正重复 id、限制数量', () => {
  assert.deepEqual(sanitizeBlocks(null), []);
  assert.deepEqual(sanitizeBlocks('x'), []);

  const gen = idGen('fix');
  const cleaned = sanitizeBlocks(
    [
      { id: 'dup', start: 540, duration: 60, title: 'A' },
      { id: 'dup', start: 600, duration: 30, title: 'B' },
      { start: 'bad' },
      null,
      { id: 'ok', start: 0, duration: 15, title: 'C' },
    ],
    gen
  );
  assert.equal(cleaned.length, 3);
  assert.equal(cleaned[0].id, 'dup');
  assert.equal(cleaned[1].id, 'fix-1', '重复 id 应被替换');
  assert.equal(cleaned[2].id, 'ok');
  assert.deepEqual(cleaned.map((b) => b.title), ['A', 'B', 'C']);

  const many = Array.from({ length: MAX_BLOCKS_PER_DAY + 30 }, (_, i) => ({
    id: `b-${i}`,
    start: i * 5,
    duration: 15,
    title: `第 ${i} 项`,
  }));
  assert.equal(sanitizeBlocks(many).length, MAX_BLOCKS_PER_DAY);
});

test('sortBlocks：按开始时间升序，同开始时间长的在前，且不改原数组', () => {
  const input = [
    block({ id: 'c', start: 600, duration: 30 }),
    block({ id: 'a', start: 540, duration: 30 }),
    block({ id: 'b', start: 540, duration: 90 }),
  ];
  const sorted = sortBlocks(input);
  assert.deepEqual(sorted.map((b) => b.id), ['b', 'a', 'c']);
  assert.deepEqual(input.map((b) => b.id), ['c', 'a', 'b'], '原数组不应被修改');
});

/* ---------- 增删改 ---------- */

test('addBlock / updateBlock / removeBlock / toggleDone 均为不可变操作', () => {
  const base = [block({ id: 'b1' })];
  const gen = idGen('new');
  const added = addBlock(base, { title: '开会', start: 600, duration: 30, category: 'work' }, gen);
  assert.equal(added.length, 2);
  assert.equal(added[1].id, 'new-1');
  assert.equal(added[1].title, '开会');
  assert.equal(base.length, 1, 'addBlock 不应修改原数组');

  const updated = updateBlock(added, 'b1', { title: '写代码（改）', done: true, duration: 120 });
  assert.equal(updated[0].title, '写代码（改）');
  assert.equal(updated[0].done, true);
  assert.equal(updated[0].duration, 120);
  assert.equal(updated[0].id, 'b1');
  assert.equal(added[0].title, '写代码', 'updateBlock 不应修改原数组');
  assert.equal(updateBlock(added, '不存在', { title: 'x' })[0].title, '写代码');

  const removed = removeBlock(added, 'b1');
  assert.deepEqual(removed.map((b) => b.title), ['开会']);
  assert.equal(added.length, 2);

  const toggled = toggleDone(added, 'b1');
  assert.equal(toggled[0].done, true);
  assert.equal(added[0].done, false);
  assert.equal(toggleDone(toggled, 'b1')[0].done, false);
});

test('addBlock 达到上限后不再追加', () => {
  const full = Array.from({ length: MAX_BLOCKS_PER_DAY }, (_, i) =>
    block({ id: `b-${i}`, start: i * 5, duration: 15 })
  );
  const result = addBlock(full, { title: '超额', start: 0, duration: 15 });
  assert.equal(result.length, MAX_BLOCKS_PER_DAY);
  assert.equal(result.some((b) => b.title === '超额'), false);
});

test('moveBlock：15 分钟吸附并限制在当天内', () => {
  const blocks = [block({ id: 'b1', start: 540, duration: 90 })];
  assert.equal(moveBlock(blocks, 'b1', 547)[0].start, 540);
  assert.equal(moveBlock(blocks, 'b1', 553)[0].start, 555);
  assert.equal(moveBlock(blocks, 'b1', -200)[0].start, 0);
  assert.equal(moveBlock(blocks, 'b1', 5000)[0].start, MINUTES_PER_DAY - 90);
  assert.equal(blocks[0].start, 540, '原数组不应被修改');
  assert.equal(moveBlock(blocks, '不存在', 0)[0].start, 540);
});

test('resizeBlock：最短 15 分钟、不超过 24:00、15 分钟吸附', () => {
  const blocks = [block({ id: 'b1', start: 1380, duration: 30 })]; // 23:00 开始
  assert.equal(resizeBlock(blocks, 'b1', 5)[0].duration, MIN_DURATION);
  assert.equal(resizeBlock(blocks, 'b1', 500)[0].duration, 60, '23:00 开始最多 60 分钟');
  assert.equal(resizeBlock(blocks, 'b1', 22)[0].duration, 15);
  assert.equal(resizeBlock(blocks, 'b1', 23)[0].duration, 30);
  assert.equal(resizeBlock(blocks, 'b1', NaN)[0].duration, 30);
  assert.equal(blocks[0].duration, 30, '原数组不应被修改');
});

test('cloneBlocks：换新 id、重置完成状态、保留其他字段', () => {
  const source = [
    block({ id: 'b1', title: '写代码', done: true, note: '备注', start: 540, duration: 90 }),
    block({ id: 'b2', title: '健身', category: 'health', done: true }),
  ];
  const gen = idGen('copy');
  const copied = cloneBlocks(source, gen);
  assert.deepEqual(copied.map((b) => b.id), ['copy-1', 'copy-2']);
  assert.deepEqual(copied.map((b) => b.done), [false, false]);
  assert.equal(copied[0].title, '写代码');
  assert.equal(copied[0].note, '备注');
  assert.equal(copied[1].category, 'health');
  assert.equal(source[0].done, true, '原数组不应被修改');
});

/* ---------- 重叠与布局 ---------- */

test('findConflicts：首尾相接不算重叠', () => {
  const adjacent = [
    block({ id: 'a', start: 540, duration: 60 }),
    block({ id: 'b', start: 600, duration: 60 }),
  ];
  assert.deepEqual(findConflicts(adjacent), []);

  const overlapping = [
    block({ id: 'a', start: 540, duration: 90 }),
    block({ id: 'b', start: 600, duration: 60 }),
    block({ id: 'c', start: 700, duration: 60 }),
  ];
  assert.deepEqual(findConflicts(overlapping), [['a', 'b']]);

  const threeWay = [
    block({ id: 'a', start: 540, duration: 120 }),
    block({ id: 'b', start: 570, duration: 60 }),
    block({ id: 'c', start: 600, duration: 60 }),
  ];
  assert.deepEqual(findConflicts(threeWay), [
    ['a', 'b'],
    ['a', 'c'],
    ['b', 'c'],
  ]);

  assert.deepEqual(findConflicts([]), []);
});

test('findOverlaps 支持排除自身', () => {
  const blocks = [
    block({ id: 'a', start: 540, duration: 60 }),
    block({ id: 'b', start: 600, duration: 60 }),
    block({ id: 'c', start: 720, duration: 30 }),
  ];
  assert.deepEqual(findOverlaps(blocks, 570, 60).map((b) => b.id), ['a', 'b']);
  assert.deepEqual(findOverlaps(blocks, 570, 60, 'a').map((b) => b.id), ['b']);
  assert.deepEqual(findOverlaps(blocks, 690, 30), []);
});

test('layoutBlocks：不重叠各占一列，重叠并排，链式重叠复用列', () => {
  const sequential = [
    block({ id: 'a', start: 540, duration: 60 }),
    block({ id: 'b', start: 600, duration: 60 }),
  ];
  assert.deepEqual(
    layoutBlocks(sequential).map((e) => [e.block.id, e.column, e.columns]),
    [
      ['a', 0, 1],
      ['b', 0, 1],
    ]
  );

  const pair = [
    block({ id: 'a', start: 540, duration: 90 }),
    block({ id: 'b', start: 570, duration: 60 }),
  ];
  assert.deepEqual(
    layoutBlocks(pair).map((e) => [e.block.id, e.column, e.columns]),
    [
      ['a', 0, 2],
      ['b', 1, 2],
    ]
  );

  const threeWay = [
    block({ id: 'a', start: 540, duration: 180 }),
    block({ id: 'b', start: 540, duration: 120 }),
    block({ id: 'c', start: 600, duration: 60 }),
  ];
  assert.deepEqual(
    layoutBlocks(threeWay).map((e) => [e.block.id, e.column, e.columns]),
    [
      ['a', 0, 3],
      ['b', 1, 3],
      ['c', 2, 3],
    ]
  );

  // 链式：A 9-11、B 10-12、C 11-13 —— C 可以复用 A 的第 0 列（A 在 11:00 结束）
  const chain = [
    block({ id: 'a', start: 540, duration: 120 }),
    block({ id: 'b', start: 600, duration: 120 }),
    block({ id: 'c', start: 660, duration: 120 }),
  ];
  assert.deepEqual(
    layoutBlocks(chain).map((e) => [e.block.id, e.column, e.columns]),
    [
      ['a', 0, 2],
      ['b', 1, 2],
      ['c', 0, 2],
    ]
  );

  // 两簇互不相连的重叠：各自列数独立
  const twoClusters = [
    block({ id: 'a', start: 540, duration: 90 }),
    block({ id: 'b', start: 570, duration: 60 }),
    block({ id: 'c', start: 720, duration: 60 }),
    block({ id: 'd', start: 720, duration: 30 }),
  ];
  assert.deepEqual(
    layoutBlocks(twoClusters).map((e) => [e.block.id, e.column, e.columns]),
    [
      ['a', 0, 2],
      ['b', 1, 2],
      ['c', 0, 2],
      ['d', 1, 2],
    ]
  );

  assert.deepEqual(layoutBlocks([]), []);
});

/* ---------- 统计与查询 ---------- */

test('summarize：总时长、完成率、分类汇总', () => {
  const empty = summarize([]);
  assert.equal(empty.count, 0);
  assert.equal(empty.totalMinutes, 0);
  assert.equal(empty.completionRate, 0);
  assert.equal(empty.minuteRate, 0);
  for (const id of CATEGORY_ORDER) {
    assert.deepEqual(empty.byCategory[id], { count: 0, minutes: 0, doneMinutes: 0 });
  }

  const blocks = [
    block({ id: 'a', start: 540, duration: 90, category: 'work', done: true }),
    block({ id: 'b', start: 720, duration: 30, category: 'work', done: false }),
    block({ id: 'c', start: 800, duration: 60, category: 'study', done: true }),
    block({ id: 'd', start: 900, duration: 30, category: 'health', done: false }),
  ];
  const s = summarize(blocks);
  assert.equal(s.count, 4);
  assert.equal(s.totalMinutes, 210);
  assert.equal(s.doneCount, 2);
  assert.equal(s.doneMinutes, 150);
  assert.equal(s.remainingCount, 2);
  assert.equal(s.remainingMinutes, 60);
  assert.equal(s.completionRate, 50);
  assert.equal(s.minuteRate, 71);
  assert.deepEqual(s.byCategory.work, { count: 2, minutes: 120, doneMinutes: 90 });
  assert.deepEqual(s.byCategory.study, { count: 1, minutes: 60, doneMinutes: 60 });
  assert.deepEqual(s.byCategory.health, { count: 1, minutes: 30, doneMinutes: 0 });
  assert.deepEqual(s.byCategory.life, { count: 0, minutes: 0, doneMinutes: 0 });
});

test('currentBlocks / nextBlock 查询当前与下一项', () => {
  const blocks = [
    block({ id: 'a', start: 540, duration: 60 }),
    block({ id: 'b', start: 630, duration: 60 }),
  ];
  assert.deepEqual(currentBlocks(blocks, 539), []);
  assert.deepEqual(currentBlocks(blocks, 540).map((b) => b.id), ['a']);
  assert.deepEqual(currentBlocks(blocks, 599).map((b) => b.id), ['a']);
  assert.deepEqual(currentBlocks(blocks, 600), [], '结束时刻不再算进行中');
  assert.deepEqual(currentBlocks(blocks, 660).map((b) => b.id), ['b']);

  assert.equal(nextBlock(blocks, 0).id, 'a');
  assert.equal(nextBlock(blocks, 540).id, 'b', '已开始的计划不算“下一项”');
  assert.equal(nextBlock(blocks, 690), null);
});

/* ---------- 模板 ---------- */

test('内置模板：数量、分类、时间合法且互不重叠', () => {
  assert.deepEqual(PRESET_ORDER, Object.keys(PRESETS));
  for (const id of PRESET_ORDER) {
    const preset = PRESETS[id];
    assert.ok(preset.name);
    assert.ok(preset.description);
    assert.ok(preset.items.length >= 5, `${id} 模板应至少 5 项`);

    const built = buildPresetBlocks(id);
    assert.equal(built.length, preset.items.length);
    for (const item of built) {
      assert.equal(item.done, false);
      assert.ok(item.start >= 0);
      assert.ok(item.start + item.duration <= MINUTES_PER_DAY);
      assert.ok(item.duration >= MIN_DURATION);
      assert.ok(CATEGORY_ORDER.includes(item.category));
      assert.ok(item.title.length > 0);
    }
    assert.deepEqual(findConflicts(built), [], `${id} 模板内部不应有时间重叠`);
    assert.equal(new Set(built.map((b) => b.id)).size, built.length);
  }
  assert.deepEqual(buildPresetBlocks('nope'), []);
  assert.equal(PRESETS.workday.items.length, 10);
  assert.equal(PRESETS.weekend.items.length, 7);
  assert.equal(PRESETS.study.items.length, 8);
  assert.equal(CATEGORIES.work.label, '工作');
  assert.equal(CATEGORIES.rest.emoji, '☕');
});
