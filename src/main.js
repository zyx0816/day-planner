/**
 * 全天计划 UI 主逻辑：
 * 负责日期切换、时间轴渲染、新建 / 编辑 / 拖拽 / 拉伸、模板、复制到其他日期、统计、
 * 导入导出、主题与 PWA 注册。
 * 纯逻辑（时间换算、重叠布局、统计、模板）全部在 src/planner.js（无 DOM 依赖，可独立跑单元测试）。
 */
import {
  SNAP_MINUTES,
  MIN_DURATION,
  MINUTES_PER_DAY,
  CATEGORIES,
  CATEGORY_ORDER,
  DEFAULT_CATEGORY,
  PRESETS,
  PRESET_ORDER,
  todayKey,
  addDays,
  isValidDateKey,
  formatDateLabel,
  formatMonthDay,
  minutesToLabel,
  labelToMinutes,
  formatDuration,
  formatRange,
  layoutBlocks,
  findConflicts,
  findOverlaps,
  summarize,
  addBlock,
  updateBlock,
  removeBlock,
  toggleDone,
  moveBlock,
  resizeBlock,
  cloneBlocks,
  buildPresetBlocks,
  currentBlocks,
  clamp,
} from './planner.js';
import { loadState, saveState, exportData, importState } from './storage.js';

/* ---------- DOM 引用 ---------- */
const byId = (id) => document.getElementById(id);
const el = {
  installBtn: byId('install-btn'),
  themeBtn: byId('theme-btn'),
  helpBtn: byId('help-btn'),
  footerHelpBtn: byId('footer-help-btn'),
  themeColorMeta: byId('theme-color-meta'),

  prevDay: byId('prev-day'),
  nextDay: byId('next-day'),
  todayBtn: byId('today-btn'),
  datePicker: byId('date-picker'),
  dateLabel: byId('date-label'),
  todayBadge: byId('today-badge'),

  statTotal: byId('stat-total'),
  statTotalSub: byId('stat-total-sub'),
  statDone: byId('stat-done'),
  statDoneSub: byId('stat-done-sub'),
  statLeft: byId('stat-left'),
  statLeftSub: byId('stat-left-sub'),
  statRate: byId('stat-rate'),
  progress: byId('progress'),
  progressBar: byId('progress-bar'),
  categoryStats: byId('category-stats'),

  addBtn: byId('add-btn'),
  templateBtn: byId('template-btn'),
  copyBtn: byId('copy-btn'),
  nowBtn: byId('now-btn'),

  schedule: byId('schedule'),
  timeGutter: byId('time-gutter'),
  timeline: byId('timeline'),
  timelineBlocks: byId('timeline-blocks'),
  timelineEmpty: byId('timeline-empty'),
  nowLine: byId('now-line'),
  dragChip: byId('drag-chip'),

  blockDialog: byId('block-dialog'),
  blockDialogTitle: byId('block-dialog-title'),
  blockForm: byId('block-form'),
  blockTitle: byId('block-title'),
  blockStart: byId('block-start'),
  blockDuration: byId('block-duration'),
  blockCategory: byId('block-category'),
  blockNote: byId('block-note'),
  blockDoneRow: byId('block-done-row'),
  blockDone: byId('block-done'),
  blockError: byId('block-error'),
  blockConflict: byId('block-conflict'),
  blockSave: byId('block-save'),
  blockDelete: byId('block-delete'),
  blockCancel: byId('block-cancel'),

  templateDialog: byId('template-dialog'),
  templateList: byId('template-list'),
  templateApply: byId('template-apply'),
  templateReplace: byId('template-replace'),
  templateCancel: byId('template-cancel'),

  copyDialog: byId('copy-dialog'),
  copyForm: byId('copy-form'),
  copySummary: byId('copy-summary'),
  copyDate: byId('copy-date'),
  copyMode: byId('copy-mode'),
  copyError: byId('copy-error'),
  copyConfirm: byId('copy-confirm'),
  copyCancel: byId('copy-cancel'),

  helpDialog: byId('help-dialog'),
  helpClose: byId('help-close'),

  exportBtn: byId('export-btn'),
  importBtn: byId('import-btn'),
  importFile: byId('import-file'),

  toast: byId('toast'),
  toastText: byId('toast-text'),
  toastAction: byId('toast-action'),
};

/* ---------- 运行状态 ---------- */
const appState = loadState(); // { settings, days }，只保存在本机
let currentDate = todayKey();
let editingBlockId = null;
let undoEntry = null; // 最近一次删除，用于「撤销」
let toastTimer = null;
let dragState = null;
let suppressClickUntil = 0;
let storageWarned = false;
let deferredPrompt = null;

/* ---------- 小工具 ---------- */
function blocksOf(date) {
  const list = appState.days[date];
  return Array.isArray(list) ? list : [];
}

function persist() {
  const ok = saveState(appState);
  if (!ok && !storageWarned) {
    storageWarned = true;
    showToast('浏览器禁用了本地存储，本次修改不会被保存');
  }
  return ok;
}

/** 写入某天的计划并立即保存、重绘 */
function setBlocks(date, blocks) {
  if (!Array.isArray(blocks) || blocks.length === 0) delete appState.days[date];
  else appState.days[date] = blocks;
  persist();
  renderAll();
}

function nowMinutes() {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

function snapValue(minutes) {
  return Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES;
}

function snapUpToQuarter(minutes) {
  return Math.min(MINUTES_PER_DAY, Math.ceil(minutes / SNAP_MINUTES) * SNAP_MINUTES);
}

/** 重绘后把焦点还给某个计划块（或其内部按钮） */
function focusBlock(id, selector = '') {
  if (!id) return;
  const blockEl = el.timelineBlocks.querySelector(`.block[data-id="${id}"]`);
  if (!blockEl) return;
  const target = selector ? blockEl.querySelector(selector) || blockEl : blockEl;
  target.focus();
}

/* ---------- 主题 ---------- */
function systemTheme() {
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function resolveTheme() {
  const pref = appState.settings.theme;
  return pref === 'light' || pref === 'dark' ? pref : systemTheme();
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const dark = theme === 'dark';
  el.themeBtn.textContent = dark ? '☀️' : '🌙';
  el.themeBtn.setAttribute('aria-label', dark ? '切换到浅色主题' : '切换到深色主题');
  if (el.themeColorMeta) {
    el.themeColorMeta.setAttribute('content', dark ? '#0b1220' : '#eef2f8');
  }
}

function toggleTheme() {
  const next = resolveTheme() === 'dark' ? 'light' : 'dark';
  appState.settings.theme = next;
  applyTheme(next);
  persist();
}

/* ---------- 轻提示 ---------- */
function hideToast() {
  clearTimeout(toastTimer);
  el.toast.hidden = true;
  el.toastAction.hidden = true;
  el.toastAction.onclick = null;
}

function showToast(message, { actionLabel = '', onAction = null } = {}) {
  clearTimeout(toastTimer);
  el.toastText.textContent = message;
  if (actionLabel && onAction) {
    el.toastAction.hidden = false;
    el.toastAction.textContent = actionLabel;
    el.toastAction.onclick = () => {
      hideToast();
      onAction();
    };
  } else {
    el.toastAction.hidden = true;
    el.toastAction.onclick = null;
  }
  el.toast.hidden = false;
  toastTimer = setTimeout(hideToast, actionLabel ? 6000 : 3200);
}

/* ---------- 渲染：日期栏 ---------- */
function renderDayBar() {
  const label = formatDateLabel(currentDate);
  const isToday = currentDate === todayKey();
  el.dateLabel.textContent = label || '无效日期';
  el.todayBadge.hidden = !isToday;
  el.todayBtn.disabled = isToday;
  el.datePicker.value = currentDate;
  el.prevDay.setAttribute('aria-label', `前一天：${formatDateLabel(addDays(currentDate, -1))}`);
  el.nextDay.setAttribute('aria-label', `后一天：${formatDateLabel(addDays(currentDate, 1))}`);
  el.timeline.setAttribute('aria-label', `${label} 的全天时间轴`);
}

/* ---------- 渲染：统计 ---------- */
function renderStats() {
  const summary = summarize(blocksOf(currentDate));
  el.statTotal.textContent = formatDuration(summary.totalMinutes);
  el.statTotalSub.textContent = `${summary.count} 项计划`;
  el.statDone.textContent = formatDuration(summary.doneMinutes);
  el.statDoneSub.textContent = `${summary.doneCount} 项已完成`;
  el.statLeft.textContent = formatDuration(summary.remainingMinutes);
  el.statLeftSub.textContent = `${summary.remainingCount} 项待完成`;
  el.statRate.textContent = `${summary.completionRate}%`;
  el.progressBar.style.width = `${summary.completionRate}%`;
  el.progress.setAttribute('aria-valuenow', String(summary.completionRate));

  el.categoryStats.innerHTML = '';
  for (const id of CATEGORY_ORDER) {
    const bucket = summary.byCategory[id];
    if (!bucket || bucket.minutes === 0) continue;
    const chip = document.createElement('span');
    chip.className = 'cat-chip';
    const dot = document.createElement('span');
    dot.className = `cat-dot cat-${id}`;
    dot.setAttribute('aria-hidden', 'true');
    const category = CATEGORIES[id];
    chip.append(dot, `${category.emoji} ${category.label} ${formatDuration(bucket.minutes)} · ${bucket.count} 项`);
    el.categoryStats.appendChild(chip);
  }
}

/* ---------- 渲染：时间轴 ---------- */
function timelineHeight() {
  return el.timeline.clientHeight || 24 * 56;
}

function createBlockElement(entry, { height: totalHeight, conflict, active }) {
  const { block, column, columns } = entry;
  const node = document.createElement('div');
  node.className = `block cat-${block.category}`;
  node.dataset.id = block.id;
  node.tabIndex = 0;
  node.setAttribute('role', 'listitem');
  if (block.done) node.classList.add('done');
  if (conflict) node.classList.add('conflict');
  if (active) node.classList.add('active');

  const top = (block.start / MINUTES_PER_DAY) * totalHeight;
  const height = Math.max(18, (block.duration / MINUTES_PER_DAY) * totalHeight - 2);
  const slot = 100 / columns;
  node.style.top = `${top}px`;
  node.style.height = `${height}px`;
  node.style.left = `calc(${column * slot}% + ${column === 0 ? 0 : 2}px)`;
  node.style.width = `calc(${slot}% - ${columns > 1 ? 4 : 0}px)`;
  if (height < 42) node.classList.add('compact');
  if (height < 26) node.classList.add('tiny');

  node.setAttribute(
    'aria-label',
    `${block.title}，${formatRange(block)}，${formatDuration(block.duration)}` +
      `${block.done ? '，已完成' : ''}${conflict ? '，与其他计划时间重叠' : ''}`
  );

  const check = document.createElement('button');
  check.type = 'button';
  check.className = 'block-check';
  check.dataset.action = 'toggle';
  check.setAttribute('aria-pressed', String(block.done));
  check.setAttribute('aria-label', block.done ? `取消完成：${block.title}` : `标记完成：${block.title}`);
  check.title = block.done ? '取消完成' : '标记完成';
  check.textContent = block.done ? '✓' : '';
  node.appendChild(check);

  const main = document.createElement('div');
  main.className = 'block-main';
  const title = document.createElement('div');
  title.className = 'block-title';
  title.textContent = block.title;
  main.appendChild(title);
  const time = document.createElement('div');
  time.className = 'block-time';
  time.textContent = `${formatRange(block)} · ${formatDuration(block.duration)}`;
  main.appendChild(time);
  if (block.note) {
    const note = document.createElement('div');
    note.className = 'block-note';
    note.textContent = block.note;
    main.appendChild(note);
  }
  node.appendChild(main);

  const resize = document.createElement('span');
  resize.className = 'block-resize';
  resize.dataset.action = 'resize';
  resize.setAttribute('aria-hidden', 'true');
  node.appendChild(resize);

  return node;
}

function renderTimeline() {
  const totalHeight = timelineHeight();
  const blocks = blocksOf(currentDate);
  const conflictIds = new Set(findConflicts(blocks).flat());
  const isToday = currentDate === todayKey();
  const activeIds = new Set(isToday ? currentBlocks(blocks, nowMinutes()).map((b) => b.id) : []);
  const entries = layoutBlocks(blocks);

  el.timelineBlocks.innerHTML = '';
  const fragment = document.createDocumentFragment();
  for (const entry of entries) {
    fragment.appendChild(
      createBlockElement(entry, {
        height: totalHeight,
        conflict: conflictIds.has(entry.block.id),
        active: activeIds.has(entry.block.id),
      })
    );
  }
  el.timelineBlocks.appendChild(fragment);
  el.timelineEmpty.hidden = blocks.length > 0;
}

function renderAll() {
  renderDayBar();
  renderStats();
  renderTimeline();
  updateNowLine();
}

/* ---------- 「现在」指示线 ---------- */
function updateNowLine() {
  const isToday = currentDate === todayKey();
  el.nowLine.hidden = !isToday;
  el.nowBtn.disabled = !isToday;
  if (!isToday) {
    for (const node of el.timelineBlocks.querySelectorAll('.block.active')) node.classList.remove('active');
    return;
  }
  const minutes = nowMinutes();
  const height = timelineHeight();
  el.nowLine.style.top = `${(minutes / MINUTES_PER_DAY) * height}px`;
  el.nowLine.setAttribute('aria-label', `当前时间 ${minutesToLabel(minutes)}`);
  const activeIds = new Set(currentBlocks(blocksOf(currentDate), minutes).map((b) => b.id));
  for (const node of el.timelineBlocks.querySelectorAll('.block')) {
    node.classList.toggle('active', activeIds.has(node.dataset.id));
  }
}

function startClock() {
  setInterval(() => {
    updateNowLine();
    renderDayBar(); // 跨过 0 点后「今天」标记会刷新
  }, 30000);
}

/** 把时间轴滚动到当前时间（其他日期则滚到早上 8 点）附近 */
function scrollToNow(smooth) {
  const isToday = currentDate === todayKey();
  const minutes = isToday ? nowMinutes() : 8 * 60;
  const height = timelineHeight();
  const target = (minutes / MINUTES_PER_DAY) * height - el.schedule.clientHeight * 0.35;
  if (typeof el.schedule.scrollTo === 'function') {
    el.schedule.scrollTo({ top: Math.max(0, target), behavior: smooth ? 'smooth' : 'auto' });
  } else {
    el.schedule.scrollTop = Math.max(0, target);
  }
}

/* ---------- 日期切换 ---------- */
function goToDate(key) {
  if (!isValidDateKey(key)) return;
  currentDate = key;
  renderAll();
  scrollToNow(false);
}

function defaultNewStart() {
  const isToday = currentDate === todayKey();
  if (isToday) {
    const now = snapUpToQuarter(nowMinutes());
    if (now <= MINUTES_PER_DAY - 60) return now;
  }
  const blocks = blocksOf(currentDate);
  let latestEnd = 0;
  for (const block of blocks) latestEnd = Math.max(latestEnd, block.start + block.duration);
  if (latestEnd > 0 && latestEnd <= MINUTES_PER_DAY - 15) return latestEnd;
  return 9 * 60;
}

/* ---------- 时间轴点击：空白处新建 ---------- */
function onTimelineClick(event) {
  if (Date.now() < suppressClickUntil) return;
  if (event.target.closest('.block')) return; // 计划块自己处理
  const rect = el.timeline.getBoundingClientRect();
  const y = event.clientY - rect.top;
  if (y < 0 || y > rect.height) return;
  const minutes = snapValue((y / rect.height) * MINUTES_PER_DAY);
  openBlockDialog({ mode: 'create', start: clamp(minutes, 0, MINUTES_PER_DAY - 60) });
}

/* ---------- 计划块点击 / 键盘 ---------- */
function onBlockClick(event) {
  if (Date.now() < suppressClickUntil) return;
  const blockEl = event.target.closest('.block');
  if (!blockEl) return;
  const id = blockEl.dataset.id;

  if (event.target.closest('.block-check')) {
    const blocks = blocksOf(currentDate);
    const block = blocks.find((item) => item.id === id);
    if (!block) return;
    setBlocks(currentDate, toggleDone(blocks, id));
    showToast(block.done ? `已取消完成：${block.title}` : `已完成：${block.title}`);
    focusBlock(id, '.block-check');
    return;
  }

  openBlockDialog({ mode: 'edit', blockId: id });
}

function onBlockKeydown(event) {
  const blockEl = event.target.closest('.block');
  if (!blockEl) return;
  if (event.target.closest('.block-check')) return; // 复选框按钮走原生行为
  const id = blockEl.dataset.id;
  if (event.key === 'Enter') {
    event.preventDefault();
    openBlockDialog({ mode: 'edit', blockId: id });
  } else if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault();
    deleteBlockById(id);
  } else if (event.key === ' ' || event.key === 'Spacebar') {
    event.preventDefault();
    const blocks = blocksOf(currentDate);
    const block = blocks.find((item) => item.id === id);
    if (!block) return;
    setBlocks(currentDate, toggleDone(blocks, id));
    showToast(block.done ? `已取消完成：${block.title}` : `已完成：${block.title}`);
    focusBlock(id);
  }
}

/* ---------- 删除与撤销 ---------- */
function deleteBlockById(id) {
  const blocks = blocksOf(currentDate);
  const target = blocks.find((item) => item.id === id);
  if (!target) return;
  undoEntry = { date: currentDate, block: target };
  setBlocks(currentDate, removeBlock(blocks, id));
  showToast(`已删除「${target.title}」`, { actionLabel: '撤销', onAction: undoDelete });
}

function undoDelete() {
  if (!undoEntry) return;
  const { date, block } = undoEntry;
  undoEntry = null;
  const blocks = blocksOf(date);
  if (!blocks.some((item) => item.id === block.id)) {
    setBlocks(date, [...blocks, block]);
  }
  if (date !== currentDate) goToDate(date);
  showToast(`已恢复「${block.title}」`);
  focusBlock(block.id);
}

/* ---------- 计划弹窗 ---------- */
function buildCategoryOptions() {
  el.blockCategory.innerHTML = '';
  for (const id of CATEGORY_ORDER) {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = `${CATEGORIES[id].emoji} ${CATEGORIES[id].label}`;
    el.blockCategory.appendChild(option);
  }
}

function showBlockError(message) {
  el.blockError.textContent = message || '';
}

function updateConflictHint() {
  const start = labelToMinutes(el.blockStart.value);
  const duration = Number(el.blockDuration.value);
  if (start == null || !Number.isFinite(duration) || duration < MIN_DURATION) {
    el.blockConflict.textContent = '';
    return;
  }
  const safeDuration = Math.min(duration, MINUTES_PER_DAY - start);
  const overlaps = findOverlaps(blocksOf(currentDate), start, safeDuration, editingBlockId);
  if (overlaps.length === 0) {
    el.blockConflict.textContent = '';
    return;
  }
  el.blockConflict.textContent = `注意：与「${overlaps.map((b) => b.title).join('」「')}」时间重叠（仍可保存）`;
}

function openBlockDialog({ mode, blockId = null, start = null }) {
  editingBlockId = mode === 'edit' ? blockId : null;
  const blocks = blocksOf(currentDate);
  const block = editingBlockId ? blocks.find((item) => item.id === editingBlockId) : null;
  if (mode === 'edit' && !block) return;

  showBlockError('');
  el.blockDialogTitle.textContent = block ? '编辑计划' : '新建计划';
  el.blockDelete.hidden = !block;
  el.blockDoneRow.hidden = !block;

  if (block) {
    el.blockTitle.value = block.title;
    el.blockStart.value = minutesToLabel(block.start);
    el.blockDuration.value = String(block.duration);
    el.blockCategory.value = block.category;
    el.blockNote.value = block.note;
    el.blockDone.checked = block.done;
  } else {
    const safeStart = clamp(snapValue(start == null ? defaultNewStart() : start), 0, MINUTES_PER_DAY - 60);
    el.blockTitle.value = '';
    el.blockStart.value = minutesToLabel(safeStart);
    el.blockDuration.value = String(Math.min(60, MINUTES_PER_DAY - safeStart));
    el.blockCategory.value = appState.settings.lastCategory || DEFAULT_CATEGORY;
    el.blockNote.value = '';
    el.blockDone.checked = false;
  }

  updateConflictHint();
  el.blockDialog.showModal();
  el.blockTitle.focus();
  el.blockTitle.select();
}

function onBlockSubmit(event) {
  event.preventDefault();
  const title = el.blockTitle.value.trim();
  const start = labelToMinutes(el.blockStart.value);
  const durationRaw = Number(el.blockDuration.value);
  const category = CATEGORY_ORDER.includes(el.blockCategory.value) ? el.blockCategory.value : DEFAULT_CATEGORY;
  const note = el.blockNote.value.trim();
  const done = el.blockDone.checked;

  if (!title) {
    showBlockError('请填写计划标题');
    el.blockTitle.focus();
    return;
  }
  if (start == null) {
    showBlockError('请选择开始时间');
    el.blockStart.focus();
    return;
  }
  if (!Number.isFinite(durationRaw) || durationRaw < MIN_DURATION) {
    showBlockError(`时长至少 ${MIN_DURATION} 分钟`);
    el.blockDuration.focus();
    return;
  }
  if (start + durationRaw > MINUTES_PER_DAY) {
    showBlockError('计划不能跨过 24:00，请缩短时长或提前开始时间');
    el.blockDuration.focus();
    return;
  }

  const duration = Math.round(durationRaw);
  appState.settings.lastCategory = category;
  const blocks = blocksOf(currentDate);

  if (editingBlockId) {
    const id = editingBlockId;
    if (!blocks.some((item) => item.id === id)) {
      el.blockDialog.close();
      return;
    }
    setBlocks(currentDate, updateBlock(blocks, id, { title, start, duration, category, note, done }));
    el.blockDialog.close();
    editingBlockId = null;
    showToast(`已保存：${title}`);
    focusBlock(id);
  } else {
    const next = addBlock(blocks, { title, start, duration, category, note, done: false });
    const created = next.find((item) => !blocks.some((old) => old.id === item.id));
    editingBlockId = null;
    showToast(`已添加：${title} · ${minutesToLabel(start)} – ${minutesToLabel(start + duration)}`);
    el.blockDialog.close();
    setBlocks(currentDate, next);
    if (created) focusBlock(created.id);
  }
}

function onBlockDelete() {
  if (!editingBlockId) return;
  const id = editingBlockId;
  el.blockDialog.close();
  editingBlockId = null;
  deleteBlockById(id);
}

/* ---------- 鼠标拖动：改开始时间 / 改时长 ---------- */
function showDragChip(text, topPx) {
  el.dragChip.textContent = text;
  el.dragChip.style.top = `${topPx}px`;
  el.dragChip.hidden = false;
}

function onBlockPointerDown(event) {
  if (event.pointerType === 'touch') return; // 触屏不改拖拽，避免和页面滚动冲突（用弹窗改时间）
  if (event.button !== 0) return;
  if (Date.now() < suppressClickUntil) return;
  const blockEl = event.target.closest('.block');
  if (!blockEl) return;
  if (event.target.closest('.block-check')) return;

  const id = blockEl.dataset.id;
  const block = blocksOf(currentDate).find((item) => item.id === id);
  const totalHeight = el.timeline.clientHeight;
  if (!block || !totalHeight) return;

  event.preventDefault();
  dragState = {
    id,
    blockEl,
    mode: event.target.closest('.block-resize') ? 'resize' : 'move',
    pointerId: event.pointerId,
    startY: event.clientY,
    origStart: block.start,
    origDuration: block.duration,
    totalHeight,
    minutesPerPixel: MINUTES_PER_DAY / totalHeight,
    preview: { start: block.start, duration: block.duration },
    moved: false,
  };
  blockEl.classList.add('dragging');
  try {
    blockEl.setPointerCapture(event.pointerId);
  } catch {
    /* 某些环境不支持指针捕获，忽略即可 */
  }
  window.addEventListener('pointermove', onDragMove);
  window.addEventListener('pointerup', onDragEnd);
  window.addEventListener('pointercancel', onDragEnd);
}

function onDragMove(event) {
  if (!dragState || event.pointerId !== dragState.pointerId) return;
  const { origStart, origDuration, totalHeight, minutesPerPixel, blockEl } = dragState;
  const deltaPx = event.clientY - dragState.startY;
  if (Math.abs(deltaPx) > 3) dragState.moved = true;
  const deltaMinutes = snapValue(deltaPx * minutesPerPixel);

  if (dragState.mode === 'move') {
    const start = clamp(origStart + deltaMinutes, 0, MINUTES_PER_DAY - origDuration);
    dragState.preview = { start, duration: origDuration };
  } else {
    const duration = clamp(origDuration + deltaMinutes, MIN_DURATION, MINUTES_PER_DAY - origStart);
    dragState.preview = { start: origStart, duration };
  }

  const { start, duration } = dragState.preview;
  blockEl.style.top = `${(start / MINUTES_PER_DAY) * totalHeight}px`;
  blockEl.style.height = `${Math.max(18, (duration / MINUTES_PER_DAY) * totalHeight - 2)}px`;
  const timeEl = blockEl.querySelector('.block-time');
  if (timeEl) timeEl.textContent = `${minutesToLabel(start)} – ${minutesToLabel(start + duration)} · ${formatDuration(duration)}`;
  showDragChip(`${minutesToLabel(start)} – ${minutesToLabel(start + duration)}`, (start / MINUTES_PER_DAY) * totalHeight);
}

function onDragEnd(event) {
  if (!dragState) return;
  if (event && event.pointerId !== undefined && event.pointerId !== dragState.pointerId) return;
  const { id, mode, origStart, origDuration, preview, blockEl, moved } = dragState;

  window.removeEventListener('pointermove', onDragMove);
  window.removeEventListener('pointerup', onDragEnd);
  window.removeEventListener('pointercancel', onDragEnd);
  blockEl.classList.remove('dragging');
  el.dragChip.hidden = true;
  dragState = null;

  if (!moved) return; // 只是点了一下：交给 click 打开编辑弹窗

  suppressClickUntil = Date.now() + 350;
  const blocks = blocksOf(currentDate);
  let next = blocks;
  if (mode === 'move' && preview.start !== origStart) next = moveBlock(blocks, id, preview.start);
  if (mode === 'resize' && preview.duration !== origDuration) next = resizeBlock(blocks, id, preview.duration);

  if (next !== blocks) {
    setBlocks(currentDate, next);
    const updated = next.find((item) => item.id === id);
    if (updated) showToast(`已调整：${updated.title} · ${formatRange(updated)}`);
    focusBlock(id);
  } else {
    renderTimeline(); // 拖回原位：按原数据重画
  }
}

/* ---------- 套用模板 ---------- */
function buildTemplateList() {
  el.templateList.innerHTML = '';
  PRESET_ORDER.forEach((id, index) => {
    const preset = PRESETS[id];
    const card = document.createElement('label');
    card.className = 'template-card';
    if (index === 0) card.classList.add('selected');

    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'template';
    input.value = id;
    input.checked = index === 0;

    const body = document.createElement('span');
    body.className = 'template-body';
    const name = document.createElement('span');
    name.className = 'template-name';
    name.textContent = preset.name;
    const desc = document.createElement('span');
    desc.className = 'template-desc';
    desc.textContent = preset.description;
    const meta = document.createElement('span');
    meta.className = 'template-meta';
    const total = preset.items.reduce((sum, item) => sum + item.duration, 0);
    meta.textContent = `${preset.items.length} 项 · 共 ${formatDuration(total)}`;
    body.append(name, desc, meta);
    card.append(input, body);

    input.addEventListener('change', () => {
      for (const node of el.templateList.querySelectorAll('.template-card')) node.classList.remove('selected');
      card.classList.add('selected');
    });
    el.templateList.appendChild(card);
  });
}

function applyTemplate(mode) {
  const selected = el.templateList.querySelector('input[name="template"]:checked');
  const presetId = selected ? selected.value : PRESET_ORDER[0];
  const preset = PRESETS[presetId];
  if (!preset) return;

  const created = buildPresetBlocks(presetId);
  const existing = blocksOf(currentDate);
  const next = mode === 'replace' ? created : [...existing, ...created];
  el.templateDialog.close();
  setBlocks(currentDate, next);
  showToast(
    mode === 'replace'
      ? `已用「${preset.name}」覆盖当天计划（${created.length} 项）`
      : `已追加「${preset.name}」${created.length} 项计划`
  );
}

/* ---------- 复制到其他日期 ---------- */
function openCopyDialog() {
  const blocks = blocksOf(currentDate);
  if (blocks.length === 0) {
    showToast('当天还没有计划可以复制');
    return;
  }
  const summary = summarize(blocks);
  el.copyDate.value = addDays(currentDate, 1);
  el.copyMode.value = 'append';
  el.copyError.textContent = '';
  el.copySummary.textContent = `将把当天 ${blocks.length} 项计划（共 ${formatDuration(summary.totalMinutes)}）复制到目标日期：`;
  el.copyDialog.showModal();
}

function onCopySubmit(event) {
  event.preventDefault();
  const target = el.copyDate.value;
  if (!isValidDateKey(target)) {
    el.copyError.textContent = '请选择有效的目标日期';
    return;
  }
  if (target === currentDate) {
    el.copyError.textContent = '目标日期不能与当前日期相同';
    return;
  }
  const source = blocksOf(currentDate);
  const copied = cloneBlocks(source);
  const existing = blocksOf(target);
  const next = el.copyMode.value === 'replace' ? copied : [...existing, ...copied];
  el.copyDialog.close();
  setBlocks(target, next);
  showToast(`已复制 ${copied.length} 项计划到 ${formatMonthDay(target)}`);
}

/* ---------- 导出 / 导入 ---------- */
function onExport() {
  const text = exportData(appState);
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `day-planner-${todayKey()}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('已导出全部计划（JSON 文件）');
}

async function onImportFile() {
  const file = el.importFile.files && el.importFile.files[0];
  el.importFile.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const result = importState(appState, text);
    if (!result.ok) {
      showToast(`导入失败：${result.error}`);
      return;
    }
    // 就地替换数据（appState 是 const，但内部字段可以替换）
    appState.settings = result.state.settings;
    for (const key of Object.keys(appState.days)) delete appState.days[key];
    Object.assign(appState.days, result.state.days);
    persist();
    renderAll();
    showToast(`已导入 ${result.importedDays} 天计划`);
  } catch (error) {
    showToast(`导入失败：${error && error.message ? error.message : error}`);
  }
}

/* ---------- 小时刻度 ---------- */
function buildTimeGutter() {
  el.timeGutter.innerHTML = '';
  for (let hour = 0; hour < 24; hour++) {
    const label = document.createElement('div');
    label.className = 'hour-label';
    label.textContent = `${String(hour).padStart(2, '0')}:00`;
    el.timeGutter.appendChild(label);
  }
}

/* ---------- PWA ---------- */
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol === 'file:') return;
  navigator.serviceWorker.register('./sw.js').catch(() => {
    /* 离线能力不可用时不影响正常使用 */
  });
}

function setupInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    el.installBtn.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    el.installBtn.hidden = true;
    showToast('已安装到本机 🎉');
  });
  el.installBtn.addEventListener('click', async () => {
    if (!deferredPrompt) {
      showToast('当前浏览器未提供安装入口，可在浏览器菜单里选择「安装应用 / 添加到主屏幕」');
      return;
    }
    deferredPrompt.prompt();
    try {
      await deferredPrompt.userChoice;
    } catch {
      /* 忽略用户取消 */
    }
    deferredPrompt = null;
    el.installBtn.hidden = true;
  });
}

/* ---------- 事件绑定 ---------- */
function bindEvents() {
  // 日期切换
  el.prevDay.addEventListener('click', () => goToDate(addDays(currentDate, -1)));
  el.nextDay.addEventListener('click', () => goToDate(addDays(currentDate, 1)));
  el.todayBtn.addEventListener('click', () => goToDate(todayKey()));
  el.datePicker.addEventListener('change', () => {
    const value = el.datePicker.value;
    if (isValidDateKey(value)) {
      goToDate(value);
    } else {
      el.datePicker.value = currentDate;
      showToast('日期格式无效');
    }
  });

  // 工具按钮
  el.addBtn.addEventListener('click', () =>
    openBlockDialog({ mode: 'create', start: clamp(defaultNewStart(), 0, MINUTES_PER_DAY - 60) })
  );
  el.templateBtn.addEventListener('click', () => el.templateDialog.showModal());
  el.copyBtn.addEventListener('click', openCopyDialog);
  el.nowBtn.addEventListener('click', () => scrollToNow(true));

  // 时间轴与计划块
  el.timeline.addEventListener('click', onTimelineClick);
  el.timelineBlocks.addEventListener('click', onBlockClick);
  el.timelineBlocks.addEventListener('keydown', onBlockKeydown);
  el.timelineBlocks.addEventListener('pointerdown', onBlockPointerDown);

  // 计划弹窗
  el.blockForm.addEventListener('submit', onBlockSubmit);
  el.blockCancel.addEventListener('click', () => el.blockDialog.close());
  el.blockDelete.addEventListener('click', onBlockDelete);
  el.blockStart.addEventListener('input', updateConflictHint);
  el.blockDuration.addEventListener('input', updateConflictHint);
  el.blockDialog.addEventListener('close', () => {
    editingBlockId = null;
  });

  // 模板弹窗
  el.templateApply.addEventListener('click', () => applyTemplate('append'));
  el.templateReplace.addEventListener('click', () => applyTemplate('replace'));
  el.templateCancel.addEventListener('click', () => el.templateDialog.close());

  // 复制弹窗
  el.copyForm.addEventListener('submit', onCopySubmit);
  el.copyCancel.addEventListener('click', () => el.copyDialog.close());

  // 说明弹窗
  el.helpBtn.addEventListener('click', () => el.helpDialog.showModal());
  el.footerHelpBtn.addEventListener('click', () => el.helpDialog.showModal());
  el.helpClose.addEventListener('click', () => el.helpDialog.close());

  // 主题与数据
  el.themeBtn.addEventListener('click', toggleTheme);
  el.exportBtn.addEventListener('click', onExport);
  el.importBtn.addEventListener('click', () => el.importFile.click());
  el.importFile.addEventListener('change', onImportFile);
}

/* ---------- 启动 ---------- */
function init() {
  applyTheme(resolveTheme());
  buildTimeGutter();
  buildCategoryOptions();
  buildTemplateList();
  bindEvents();
  renderAll();
  requestAnimationFrame(() => scrollToNow(false));
  startClock();
  registerServiceWorker();
  setupInstallPrompt();

  // 跟随系统主题变化（用户没有手动指定主题时）
  if (window.matchMedia) {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', () => {
        if (!appState.settings.theme) applyTheme(resolveTheme());
      });
    }
  }
}

init();

