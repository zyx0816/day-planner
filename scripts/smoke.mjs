/**
 * 端到端冒烟测试（零依赖）：
 * 启动本地静态服务器 + 无头 Edge/Chrome，通过 Chrome DevTools Protocol 驱动真实页面。
 * 运行：npm run smoke
 * 覆盖：初始渲染、新建计划、重叠并排、完成打卡、编辑、点击空白新建、模板、复制到其他日期、
 *       日期切换、删除与撤销、键盘操作、主题、导出 / 导入、Service Worker 与离线重载。
 * 可用环境变量 BROWSER_PATH 指定浏览器可执行文件路径。
 * 设置 SMOKE_URL（如 https://zyx0816.github.io/day-planner/）可直接对已部署的线上站点跑同一套用例。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const HTTP_PORT = 4195;
const CDP_PORT = 9335;
const EXTERNAL_URL = process.env.SMOKE_URL || '';
const BASE_URL = EXTERNAL_URL || `http://127.0.0.1:${HTTP_PORT}/`;
const PAGE_TITLE = '全天计划 · Day Planner';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findBrowser() {
  const candidates = [
    process.env.BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error('找不到 Edge / Chrome，请用环境变量 BROWSER_PATH 指定浏览器可执行文件');
}

async function waitFor(fn, { timeout = 15000, interval = 150, label = '条件' } = {}) {
  const deadline = Date.now() + timeout;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(interval);
  }
  throw new Error(`等待超时：${label}${lastError ? `（${lastError.message}）` : ''}`);
}

/** 极简 CDP WebSocket 客户端（Node 22+ 自带全局 WebSocket） */
class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ws = null;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', () => reject(new Error('WebSocket 连接失败')));
      ws.addEventListener('message', (event) => {
        const message = JSON.parse(event.data);
        if (message.id && this.pending.has(message.id)) {
          const { resolve: res, reject: rej } = this.pending.get(message.id);
          this.pending.delete(message.id);
          if (message.error) rej(new Error(`${message.error.message} (${message.error.code})`));
          else res(message.result);
        } else if (message.method) {
          const handlers = this.listeners.get(message.method);
          if (handlers) for (const handler of handlers) handler(message.params);
        }
      });
      ws.addEventListener('close', () => {
        for (const { reject: rej } of this.pending.values()) rej(new Error('CDP 连接已关闭'));
        this.pending.clear();
      });
    });
  }

  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(handler);
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      /* 忽略 */
    }
  }
}

/** 与浏览器端同规则的日期键工具（本地时区） */
function dateKeyOf(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addDaysKey(key, delta) {
  const [year, month, day] = key.split('-').map(Number);
  return dateKeyOf(new Date(year, month - 1, day + delta));
}

const STORAGE_KEY = 'day-planner:v1';

async function main() {
  const browserPath = findBrowser();
  const profileDir = mkdtempSync(path.join(os.tmpdir(), 'day-planner-smoke-'));
  let server = null;
  let browser = null;
  let client = null;
  let exitCode = 0;

  try {
    // 1) 启动静态服务器（对线上站点测试时跳过）
    if (!EXTERNAL_URL) {
      server = spawn(process.execPath, ['scripts/serve.mjs', '--port', String(HTTP_PORT)], {
        cwd: projectRoot,
        stdio: 'ignore',
      });
      await waitFor(async () => (await fetch(BASE_URL)).ok, { label: '本地服务器启动' });
    } else {
      console.log(`（使用外部站点：${EXTERNAL_URL}）`);
    }

    // 2) 启动无头浏览器并连接 CDP
    browser = spawn(
      browserPath,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--mute-audio',
        `--user-data-dir=${profileDir}`,
        `--remote-debugging-port=${CDP_PORT}`,
        '--remote-allow-origins=*',
        '--window-size=1280,900',
        'about:blank',
      ],
      { stdio: 'ignore' }
    );
    await waitFor(async () => (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).ok, {
      label: '浏览器远程调试端口',
    });
    const pageTarget = await waitFor(
      async () => {
        const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
        return targets.find((target) => target.type === 'page') || null;
      },
      { label: '页面调试目标' }
    );

    client = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Log.enable');

    const pageErrors = [];
    client.on('Runtime.exceptionThrown', (params) => {
      pageErrors.push(
        params.exceptionDetails.exception?.description || params.exceptionDetails.text || '未知异常'
      );
    });
    client.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        pageErrors.push(params.args.map((a) => a.value ?? a.description).join(' '));
      }
    });
    client.on('Log.entryAdded', (params) => {
      if (params.entry.level === 'error') pageErrors.push(params.entry.text);
    });

    const loadPromise = new Promise((resolve) => client.on('Page.loadEventFired', resolve));
    await client.send('Page.navigate', { url: BASE_URL });
    await loadPromise;
    await sleep(500);

    async function evaluate(expression) {
      const result = await client.send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails) {
        throw new Error(
          result.exceptionDetails.exception?.description || result.exceptionDetails.text
        );
      }
      return result.result.value;
    }

    // 等应用完成首屏渲染（线上站点加载较慢时更稳）
    await waitFor(async () => await evaluate(`document.querySelectorAll('.hour-label').length === 24`), {
      label: '应用渲染完成',
    });

    /* ---------- 用例 1：初始渲染 ---------- */
    const initial = await evaluate(`(() => ({
      title: document.title,
      hours: document.querySelectorAll('.hour-label').length,
      firstHour: document.querySelector('.hour-label')?.textContent,
      blocks: document.querySelectorAll('.block').length,
      dateLabel: document.getElementById('date-label').textContent,
      badgeHidden: document.getElementById('today-badge').hidden,
      todayDisabled: document.getElementById('today-btn').disabled,
      total: document.getElementById('stat-total').textContent,
      rate: document.getElementById('stat-rate').textContent,
      emptyHidden: document.getElementById('timeline-empty').hidden,
      nowHidden: document.getElementById('now-line').hidden,
      todayKey: (() => {
        const d = new Date();
        const p = (n) => String(n).padStart(2, '0');
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
      })(),
    }))()`);
    assert.equal(initial.title, PAGE_TITLE);
    assert.equal(initial.hours, 24);
    assert.equal(initial.firstHour, '00:00');
    assert.equal(initial.blocks, 0);
    assert.match(initial.dateLabel, /^\d+月\d+日 星期./);
    assert.equal(initial.badgeHidden, false);
    assert.equal(initial.todayDisabled, true);
    assert.equal(initial.total, '0 分钟');
    assert.equal(initial.rate, '0%');
    assert.equal(initial.emptyHidden, false, '空日期应显示引导文案');
    assert.equal(initial.nowHidden, false, '今天应显示「现在」指示线');
    const today = initial.todayKey;
    const tomorrow = addDaysKey(today, 1);
    console.log(`✔ 初始渲染：24 小时刻度 / 0 项计划 / 日期 ${initial.dateLabel}`);

    /* ---------- 用例 2：新建第一项计划 ---------- */
    const first = await evaluate(`(() => {
      document.getElementById('add-btn').click();
      const dialogOpen = document.getElementById('block-dialog').open;
      const dialogTitle = document.getElementById('block-dialog-title').textContent;
      const startDefault = document.getElementById('block-start').value;
      document.getElementById('block-title').value = '写代码';
      document.getElementById('block-start').value = '09:00';
      document.getElementById('block-duration').value = '90';
      document.getElementById('block-category').value = 'work';
      document.getElementById('block-note').value = '专注模式';
      document.getElementById('block-save').click();
      const block = document.querySelector('.block');
      const saved = JSON.parse(localStorage.getItem('${STORAGE_KEY}') || 'null');
      return {
        dialogOpen,
        dialogTitle,
        startDefault,
        closed: !document.getElementById('block-dialog').open,
        blocks: document.querySelectorAll('.block').length,
        blockTitle: block?.querySelector('.block-title').textContent,
        blockTime: block?.querySelector('.block-time').textContent,
        blockNote: block?.querySelector('.block-note')?.textContent || '',
        catClass: block?.classList.contains('cat-work'),
        total: document.getElementById('stat-total').textContent,
        totalSub: document.getElementById('stat-total-sub').textContent,
        emptyHidden: document.getElementById('timeline-empty').hidden,
        saved,
      };
    })()`);
    assert.equal(first.dialogOpen, true);
    assert.equal(first.dialogTitle, '新建计划');
    assert.match(first.startDefault, /^\d{2}:\d{2}$/, '默认开始时间应为 HH:MM');
    assert.equal(first.closed, true);
    assert.equal(first.blocks, 1);
    assert.equal(first.blockTitle, '写代码');
    assert.equal(first.blockTime, '09:00 – 10:30 · 1 小时 30 分钟');
    assert.equal(first.blockNote, '专注模式');
    assert.equal(first.catClass, true);
    assert.equal(first.total, '1 小时 30 分钟');
    assert.equal(first.totalSub, '1 项计划');
    assert.equal(first.emptyHidden, true);
    const savedDay = first.saved.days[today];
    assert.equal(savedDay.length, 1);
    assert.equal(savedDay[0].start, 540);
    assert.equal(savedDay[0].duration, 90);
    assert.equal(savedDay[0].category, 'work');
    console.log('✔ 新建计划：保存后渲染 09:00 – 10:30，并写入本地存储');

    /* ---------- 用例 3：与已有计划重叠 → 并排显示 + 冲突提示 ---------- */
    const second = await evaluate(`(() => {
      document.getElementById('add-btn').click();
      document.getElementById('block-title').value = '开会';
      document.getElementById('block-start').value = '10:00';
      document.getElementById('block-duration').value = '60';
      document.getElementById('block-category').value = 'study';
      document.getElementById('block-start').dispatchEvent(new Event('input', { bubbles: true }));
      const conflictHint = document.getElementById('block-conflict').textContent;
      document.getElementById('block-save').click();
      const blocks = Array.from(document.querySelectorAll('.block'));
      return {
        conflictHint,
        blocks: blocks.length,
        conflictCount: blocks.filter((b) => b.classList.contains('conflict')).length,
        lefts: blocks.map((b) => b.style.left),
        widths: blocks.map((b) => b.style.width),
        total: document.getElementById('stat-total').textContent,
      };
    })()`);
    assert.match(second.conflictHint, /写代码/, '编辑弹窗应提示与哪项计划重叠');
    assert.match(second.conflictHint, /时间重叠/);
    assert.equal(second.blocks, 2);
    assert.equal(second.conflictCount, 2, '重叠的两个计划都应带冲突样式');
    assert.notEqual(second.lefts[0], second.lefts[1], '重叠计划应并排摆放');
    assert.ok(second.widths.every((w) => w.includes('50%')), '两个重叠计划各占一半宽度');
    assert.equal(second.total, '2 小时 30 分钟');
    console.log('✔ 重叠计划：并排显示并带冲突标记，编辑时提示重叠对象');

    /* ---------- 用例 4：点击圆圈标记完成 ---------- */
    const toggled = await evaluate(`(() => {
      const findBlock = () => Array.from(document.querySelectorAll('.block')).find((b) => b.querySelector('.block-title').textContent === '写代码');
      findBlock().querySelector('.block-check').click();
      const updated = findBlock();
      const saved = JSON.parse(localStorage.getItem('${STORAGE_KEY}'));
      const card = saved.days[Object.keys(saved.days)[0]].find((b) => b.title === '写代码');
      return {
        doneClass: updated.classList.contains('done'),
        checkPressed: updated.querySelector('.block-check').getAttribute('aria-pressed'),
        checkText: updated.querySelector('.block-check').textContent,
        done: document.getElementById('stat-done').textContent,
        doneSub: document.getElementById('stat-done-sub').textContent,
        left: document.getElementById('stat-left').textContent,
        rate: document.getElementById('stat-rate').textContent,
        progressNow: document.getElementById('progress').getAttribute('aria-valuenow'),
        savedDone: card.done,
      };
    })()`);
    assert.equal(toggled.doneClass, true);
    assert.equal(toggled.checkPressed, 'true');
    assert.equal(toggled.checkText, '✓');
    assert.equal(toggled.done, '1 小时 30 分钟');
    assert.equal(toggled.doneSub, '1 项已完成');
    assert.equal(toggled.left, '1 小时');
    assert.equal(toggled.rate, '50%');
    assert.equal(toggled.progressNow, '50');
    assert.equal(toggled.savedDone, true);
    console.log('✔ 完成打卡：完成率 50%，进度条与本地存储同步');

    /* ---------- 用例 5：点击计划编辑 ---------- */
    const edited = await evaluate(`(() => {
      const findBlock = () => Array.from(document.querySelectorAll('.block')).find((b) => b.querySelector('.block-title').textContent === '写代码');
      findBlock().click();
      const open = document.getElementById('block-dialog').open;
      const title = document.getElementById('block-dialog-title').textContent;
      const value = document.getElementById('block-title').value;
      const doneChecked = document.getElementById('block-done').checked;
      const deleteHidden = document.getElementById('block-delete').hidden;
      document.getElementById('block-title').value = '写代码（改）';
      document.getElementById('block-duration').value = '120';
      document.getElementById('block-save').click();
      const updated = Array.from(document.querySelectorAll('.block')).find((b) => b.querySelector('.block-title').textContent === '写代码（改）');
      return {
        open,
        title,
        value,
        doneChecked,
        deleteHidden,
        closed: !document.getElementById('block-dialog').open,
        time: updated?.querySelector('.block-time').textContent,
        total: document.getElementById('stat-total').textContent,
      };
    })()`);
    assert.equal(edited.open, true);
    assert.equal(edited.title, '编辑计划');
    assert.equal(edited.value, '写代码');
    assert.equal(edited.doneChecked, true);
    assert.equal(edited.deleteHidden, false);
    assert.equal(edited.closed, true);
    assert.equal(edited.time, '09:00 – 11:00 · 2 小时');
    assert.equal(edited.total, '3 小时');
    console.log('✔ 编辑计划：标题与时长更新后统计同步为 3 小时');

    /* ---------- 用例 6：点击时间轴空白处新建 ---------- */
    const emptyClick = await evaluate(`(() => {
      const timeline = document.getElementById('timeline');
      const rect = timeline.getBoundingClientRect();
      const hourHeight = rect.height / 24;
      timeline.dispatchEvent(new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + hourHeight * 1.5 + 2,
      }));
      const open = document.getElementById('block-dialog').open;
      const start = document.getElementById('block-start').value;
      document.getElementById('block-cancel').click();
      return { open, start, closed: !document.getElementById('block-dialog').open, blocks: document.querySelectorAll('.block').length };
    })()`);
    assert.equal(emptyClick.open, true);
    assert.equal(emptyClick.start, '01:30', '点击 01:30 位置应预填 01:30');
    assert.equal(emptyClick.closed, true);
    assert.equal(emptyClick.blocks, 2);
    console.log('✔ 点击空白时间格：按 15 分钟吸附预填开始时间 01:30');

    /* ---------- 用例 7：套用模板（追加 / 覆盖） ---------- */
    const templated = await evaluate(`(() => {
      document.getElementById('template-btn').click();
      const open = document.getElementById('template-dialog').open;
      const cards = document.querySelectorAll('.template-card').length;
      const weekend = document.querySelector('input[name="template"][value="weekend"]');
      weekend.checked = true;
      weekend.dispatchEvent(new Event('change', { bubbles: true }));
      const selected = document.querySelector('.template-card.selected input')?.value;
      document.getElementById('template-apply').click();
      const titles = Array.from(document.querySelectorAll('.block-title')).map((n) => n.textContent);
      return {
        open,
        cards,
        selected,
        closed: !document.getElementById('template-dialog').open,
        blocks: document.querySelectorAll('.block').length,
        titles,
      };
    })()`);
    assert.equal(templated.open, true);
    assert.equal(templated.cards, 3);
    assert.equal(templated.selected, 'weekend');
    assert.equal(templated.closed, true);
    assert.equal(templated.blocks, 9, '原 2 项 + 周末模板 7 项');
    assert.ok(templated.titles.includes('户外 / 运动'));
    console.log('✔ 套用模板（追加）：2 项原有 + 周末模板 7 项 = 9 项');

    const replaced = await evaluate(`(() => {
      document.getElementById('template-btn').click();
      const study = document.querySelector('input[name="template"][value="study"]');
      study.checked = true;
      study.dispatchEvent(new Event('change', { bubbles: true }));
      document.getElementById('template-replace').click();
      const blocks = Array.from(document.querySelectorAll('.block'));
      return {
        blocks: blocks.length,
        titles: blocks.map((b) => b.querySelector('.block-title').textContent),
        total: document.getElementById('stat-total').textContent,
      };
    })()`);
    assert.equal(replaced.blocks, 8, '覆盖后只剩学习日模板 8 项');
    assert.ok(replaced.titles.includes('复习昨天内容'));
    assert.ok(!replaced.titles.includes('写代码（改）'), '覆盖应移除原有计划');
    assert.equal(replaced.total, '9 小时 30 分钟');
    console.log('✔ 套用模板（覆盖）：只剩学习日模板 8 项，共 9 小时 30 分钟');

    /* ---------- 用例 8：复制到明天 ---------- */
    const copied = await evaluate(`(() => {
      document.getElementById('copy-btn').click();
      const open = document.getElementById('copy-dialog').open;
      const dateValue = document.getElementById('copy-date').value;
      const summary = document.getElementById('copy-summary').textContent;
      document.getElementById('copy-confirm').click();
      const saved = JSON.parse(localStorage.getItem('${STORAGE_KEY}'));
      return {
        open,
        dateValue,
        summary,
        closed: !document.getElementById('copy-dialog').open,
        days: Object.keys(saved.days).sort(),
        todayCount: saved.days['${today}']?.length || 0,
        tomorrowCount: saved.days['${tomorrow}']?.length || 0,
        toast: document.getElementById('toast-text').textContent,
      };
    })()`);
    assert.equal(copied.open, true);
    assert.equal(copied.dateValue, tomorrow, '默认目标日期是明天');
    assert.match(copied.summary, /8 项计划/);
    assert.equal(copied.closed, true);
    assert.equal(copied.todayCount, 8);
    assert.equal(copied.tomorrowCount, 8, '明天应得到 8 项复制过来的计划');
    assert.ok(copied.toast.includes('已复制 8 项计划'), '应提示复制结果');
    console.log('✔ 复制到明天：目标日期写入 8 项计划');

    /* ---------- 用例 9：前后翻页与「回到今天」 ---------- */
    const nav = await evaluate(`(() => {
      document.getElementById('next-day').click();
      const label = document.getElementById('date-label').textContent;
      const badgeHidden = document.getElementById('today-badge').hidden;
      const blocks = document.querySelectorAll('.block').length;
      const nowHidden = document.getElementById('now-line').hidden;
      const todayDisabled = document.getElementById('today-btn').disabled;
      document.getElementById('today-btn').click();
      return {
        label,
        badgeHidden,
        blocks,
        nowHidden,
        todayDisabled,
        backLabel: document.getElementById('date-label').textContent,
        backBlocks: document.querySelectorAll('.block').length,
        badgeBackHidden: document.getElementById('today-badge').hidden,
      };
    })()`);
    assert.notEqual(nav.label, initial.dateLabel);
    assert.equal(nav.badgeHidden, true, '非今天不显示「今天」徽标');
    assert.equal(nav.blocks, 8);
    assert.equal(nav.nowHidden, true, '非今天隐藏「现在」指示线');
    assert.equal(nav.todayDisabled, false);
    assert.equal(nav.backLabel, initial.dateLabel);
    assert.equal(nav.backBlocks, 8);
    assert.equal(nav.badgeBackHidden, false);
    console.log('✔ 日期切换：明天 8 项计划，非今天隐藏「现在」线，可回到今天');

    /* ---------- 用例 10：日期选择器 ---------- */
    const picked = await evaluate(`(() => {
      const input = document.getElementById('date-picker');
      input.value = '2025-01-15';
      input.dispatchEvent(new Event('change', { bubbles: true }));
      const result = {
        label: document.getElementById('date-label').textContent,
        blocks: document.querySelectorAll('.block').length,
        emptyHidden: document.getElementById('timeline-empty').hidden,
        total: document.getElementById('stat-total').textContent,
        prevAria: document.getElementById('prev-day').getAttribute('aria-label'),
      };
      input.value = '${today}';
      input.dispatchEvent(new Event('change', { bubbles: true }));
      result.backBlocks = document.querySelectorAll('.block').length;
      return result;
    })()`);
    assert.equal(picked.label, '1月15日 星期三');
    assert.equal(picked.blocks, 0);
    assert.equal(picked.emptyHidden, false);
    assert.equal(picked.total, '0 分钟');
    assert.match(picked.prevAria, /1月14日/);
    assert.equal(picked.backBlocks, 8);
    console.log('✔ 日期选择器：切到 2025-01-15（空计划），再切回今天');

    /* ---------- 用例 11：弹窗删除 + 撤销 ---------- */
    const removed = await evaluate(`(() => {
      document.querySelector('.block').click();
      const dialogOpen = document.getElementById('block-dialog').open;
      document.getElementById('block-delete').click();
      const result = {
        dialogOpen,
        closed: !document.getElementById('block-dialog').open,
        afterDelete: document.querySelectorAll('.block').length,
        toastText: document.getElementById('toast-text').textContent,
        actionHidden: document.getElementById('toast-action').hidden,
        actionLabel: document.getElementById('toast-action').textContent,
      };
      document.getElementById('toast-action').click();
      result.afterUndo = document.querySelectorAll('.block').length;
      result.undoToast = document.getElementById('toast-text').textContent;
      return result;
    })()`);
    assert.equal(removed.dialogOpen, true);
    assert.equal(removed.closed, true);
    assert.equal(removed.afterDelete, 7);
    assert.match(removed.toastText, /已删除/);
    assert.equal(removed.actionHidden, false);
    assert.equal(removed.actionLabel, '撤销');
    assert.equal(removed.afterUndo, 8, '撤销后应恢复被删除的计划');
    assert.match(removed.undoToast, /已恢复/);
    console.log('✔ 删除与撤销：删除后 7 项，点「撤销」恢复为 8 项');

    /* ---------- 用例 12：键盘操作 ---------- */
    const keyboard = await evaluate(`(() => {
      const first = document.querySelector('.block');
      first.focus();
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      const opened = document.getElementById('block-dialog').open;
      document.getElementById('block-cancel').click();
      document.querySelector('.block').focus();
      document.querySelector('.block').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
      const doneAfterSpace = document.querySelector('.block').classList.contains('done');
      document.querySelector('.block').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
      const doneAfterSecond = document.querySelector('.block').classList.contains('done');
      const before = document.querySelectorAll('.block').length;
      document.querySelector('.block').dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
      const afterDelete = document.querySelectorAll('.block').length;
      document.getElementById('toast-action').click();
      return { opened, doneAfterSpace, doneAfterSecond, before, afterDelete, afterUndo: document.querySelectorAll('.block').length };
    })()`);
    assert.equal(keyboard.opened, true, 'Enter 应打开编辑弹窗');
    assert.equal(keyboard.doneAfterSpace, true, '空格应标记完成');
    assert.equal(keyboard.doneAfterSecond, false, '再按空格应取消完成');
    assert.equal(keyboard.before, 8);
    assert.equal(keyboard.afterDelete, 7, 'Delete 应删除计划');
    assert.equal(keyboard.afterUndo, 8);
    console.log('✔ 键盘：Enter 编辑、空格切换完成、Delete 删除并可撤销');

    /* ---------- 用例 13：主题与说明弹窗 ---------- */
    const ui = await evaluate(`(() => {
      const before = document.documentElement.dataset.theme;
      document.getElementById('theme-btn').click();
      const after = document.documentElement.dataset.theme;
      const saved = JSON.parse(localStorage.getItem('${STORAGE_KEY}')).settings.theme;
      document.getElementById('theme-btn').click();
      document.getElementById('help-btn').click();
      const helpOpen = document.getElementById('help-dialog').open;
      document.getElementById('help-close').click();
      const helpClosed = !document.getElementById('help-dialog').open;
      document.getElementById('footer-help-btn').click();
      const footerHelpOpen = document.getElementById('help-dialog').open;
      document.getElementById('help-close').click();
      return {
        before,
        after,
        saved,
        restored: document.documentElement.dataset.theme,
        helpOpen,
        helpClosed,
        footerHelpOpen,
      };
    })()`);
    assert.notEqual(ui.before, ui.after);
    assert.equal(ui.saved, ui.after, '主题选择应写入本地存储');
    assert.equal(ui.restored, ui.before);
    assert.equal(ui.helpOpen, true);
    assert.equal(ui.helpClosed, true);
    assert.equal(ui.footerHelpOpen, true);
    console.log('✔ 主题切换与使用说明弹窗正常');

    /* ---------- 用例 14：导出 JSON ---------- */
    const exported = await evaluate(`(async () => {
      const origCreate = URL.createObjectURL;
      const origClick = HTMLAnchorElement.prototype.click;
      let blob = null;
      let filename = '';
      URL.createObjectURL = (b) => { blob = b; return 'blob:stub'; };
      HTMLAnchorElement.prototype.click = function () { filename = this.download; };
      document.getElementById('export-btn').click();
      URL.createObjectURL = origCreate;
      HTMLAnchorElement.prototype.click = origClick;
      const text = blob ? await blob.text() : '';
      return { filename, text, toast: document.getElementById('toast-text').textContent };
    })()`);
    assert.equal(exported.filename, `day-planner-${today}.json`);
    const exportedJson = JSON.parse(exported.text);
    assert.equal(exportedJson.app, 'day-planner');
    assert.equal(exportedJson.days[today].length, 8);
    assert.equal(exportedJson.days[tomorrow].length, 8);
    assert.ok(exported.toast.includes('已导出'));
    console.log('✔ 导出：生成 day-planner-<今天>.json，包含今天与明天的计划');

    /* ---------- 用例 15：导入 JSON ---------- */
    const importDate = addDaysKey(today, -30);
    const importPayload = JSON.stringify({
      app: 'day-planner',
      version: 1,
      days: {
        [importDate]: [
          { id: 'imp-1', title: '导入的计划', start: 600, duration: 45, category: 'study', done: false, note: '来自备份' },
        ],
      },
    });
    const imported = await evaluate(`(async () => {
      const input = document.getElementById('import-file');
      const dt = new DataTransfer();
      dt.items.add(new File([${JSON.stringify(importPayload)}], 'backup.json', { type: 'application/json' }));
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 300));
      const saved = JSON.parse(localStorage.getItem('${STORAGE_KEY}'));
      const picker = document.getElementById('date-picker');
      picker.value = '${importDate}';
      picker.dispatchEvent(new Event('change', { bubbles: true }));
      const block = document.querySelector('.block');
      const result = {
        toast: document.getElementById('toast-text').textContent,
        importedCount: saved.days['${importDate}']?.length || 0,
        title: block?.querySelector('.block-title').textContent,
        time: block?.querySelector('.block-time').textContent,
        note: block?.querySelector('.block-note')?.textContent || '',
        todayStill: saved.days['${today}']?.length || 0,
      };
      picker.value = '${today}';
      picker.dispatchEvent(new Event('change', { bubbles: true }));
      return result;
    })()`);
    assert.match(imported.toast, /已导入 1 天计划/);
    assert.equal(imported.importedCount, 1);
    assert.equal(imported.title, '导入的计划');
    assert.equal(imported.time, '10:00 – 10:45 · 45 分钟');
    assert.equal(imported.note, '来自备份');
    assert.equal(imported.todayStill, 8, '导入不应影响其他日期');
    console.log('✔ 导入：合并 1 天计划，原日期数据保留');

    /* ---------- 页面错误检查 ---------- */
    assert.deepEqual(pageErrors, [], `页面出现 JS 错误：\n${pageErrors.join('\n')}`);
    console.log('✔ 全流程无控制台错误 / 未捕获异常');

    /* ---------- 用例 16：Service Worker 与离线可用 ---------- */
    const swState = await evaluate(`Promise.race([
      navigator.serviceWorker.ready.then((reg) => ({ active: !!reg.active, scope: reg.scope })),
      new Promise((resolve) => setTimeout(() => resolve(null), 5000)),
    ])`);
    assert.ok(swState && swState.active, 'Service Worker 应注册并激活');
    console.log(`✔ Service Worker 已激活：${swState.scope}`);

    await client.send('Network.enable');
    await client.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    const offlineLoad = new Promise((resolve) => client.on('Page.loadEventFired', resolve));
    await client.send('Page.reload', {});
    await Promise.race([offlineLoad, sleep(8000)]);
    await sleep(600);
    const offlineState = await evaluate(`(() => {
      try {
        return {
          title: document.title,
          blocks: document.querySelectorAll('.block').length,
          total: document.getElementById('stat-total')?.textContent || null,
          hours: document.querySelectorAll('.hour-label').length,
        };
      } catch (error) {
        return { error: String(error) };
      }
    })()`);
    assert.equal(offlineState.title, PAGE_TITLE);
    assert.equal(offlineState.blocks, 8);
    assert.equal(offlineState.total, '9 小时 30 分钟');
    assert.equal(offlineState.hours, 24);
    console.log('✔ 断网后刷新：Service Worker 离线回退渲染正常');

    await client.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });

    console.log('\n全部冒烟用例通过 🎉');
  } catch (error) {
    exitCode = 1;
    console.error('✖ 冒烟测试失败：', error && error.stack ? error.stack : error);
  } finally {
    if (client) client.close();
    if (browser) browser.kill();
    if (server) server.kill();
    await sleep(500);
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      /* 浏览器可能仍占用临时目录，忽略 */
    }
  }

  process.exit(exitCode);
}

main();
