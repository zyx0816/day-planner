/**
 * 一键部署到 GitHub Pages（零依赖）。
 * 运行：npm run deploy
 * 流程：GitHub 设备码授权 → 创建/复用仓库 → 提交并推送到 main → 开启 GitHub Pages → 等待构建 → 验证公网地址。
 * 也可通过环境变量 GITHUB_TOKEN（classic token，需 repo 权限）跳过授权步骤；GITHUB_REPO 可自定义仓库名。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const REPO_NAME = process.env.GITHUB_REPO || 'day-planner';
const CLIENT_ID = '178c6fc778ccc68e1d6a'; // GitHub CLI 的公开 OAuth client id
const TOKEN_FILE = path.join(os.tmpdir(), 'day-planner-gh-token.txt');
const API = 'https://api.github.com';
const PAGE_TITLE = '全天计划 · Day Planner';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (...args) =>
  console.log(`[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}]`, ...args);

function run(cmd, args) {
  log('$', cmd, args.join(' '));
  const res = spawnSync(cmd, args, { cwd: projectRoot, encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} 失败 (exit ${res.status}):\n${res.stdout}\n${res.stderr}`);
  }
  return (res.stdout || '').trim();
}

/** 带超时与重试的 fetch：GitHub 在本机网络下偶尔抖动，不能因为一次失败退出 */
async function fetchRetry(url, options = {}, { retries = 4, timeoutMs = 20000, label = '' } = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      lastError = error;
      const cause = error && error.cause
        ? error.cause.message || error.cause.code || String(error.cause)
        : '';
      log(`网络请求失败${label ? `（${label}）` : ''} 第 ${attempt}/${retries} 次: ${error.message}${cause ? ` / ${cause}` : ''}`);
      if (attempt < retries) await sleep(1500 * attempt);
    }
  }
  throw lastError;
}

async function api(token, method, urlPath, body) {
  const res = await fetchRetry(`${API}${urlPath}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'day-planner-deploy',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, ok: res.ok, data };
}

/** GitHub OAuth 设备码流程：适合无浏览器回调的本地脚本 */
async function getToken() {
  if (process.env.GITHUB_TOKEN) {
    log('使用环境变量 GITHUB_TOKEN');
    return process.env.GITHUB_TOKEN.trim();
  }
  if (existsSync(TOKEN_FILE)) {
    const saved = readFileSync(TOKEN_FILE, 'utf8').trim();
    if (saved) {
      log('检测到上次授权保存的 token，继续使用');
      return saved;
    }
  }

  const codeRes = await fetchRetry('https://github.com/login/device/code', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'day-planner-deploy',
    },
    body: new URLSearchParams({ client_id: CLIENT_ID, scope: 'repo' }),
  }, { label: '申请设备码' });
  const codeData = await codeRes.json();
  if (!codeData.device_code) {
    throw new Error(`获取设备码失败: ${JSON.stringify(codeData)}`);
  }
  log(`@@请打开 ${codeData.verification_uri} 并输入验证码：${codeData.user_code}@@`);
  log(`验证码大约 ${Math.round((Number(codeData.expires_in) || 900) / 60)} 分钟内有效，正在等待授权...`);

  const intervalMs = Math.max(5, Number(codeData.interval) || 5) * 1000;
  const deadline = Date.now() + (Number(codeData.expires_in) || 900) * 1000;
  while (Date.now() < deadline) {
    await sleep(intervalMs);
    let tokenData;
    try {
      const tokenRes = await fetchRetry('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'day-planner-deploy',
        },
        body: new URLSearchParams({
          client_id: CLIENT_ID,
          device_code: codeData.device_code,
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        }),
      }, { retries: 2, timeoutMs: 15000, label: '轮询授权' });
      tokenData = await tokenRes.json();
    } catch (error) {
      log('轮询授权暂时失败，稍后继续:', error.message);
      continue;
    }
    if (tokenData.access_token) {
      writeFileSync(TOKEN_FILE, tokenData.access_token, 'utf8');
      log('GitHub 授权成功（token 仅临时保存在本机，部署完成后自动删除）');
      return tokenData.access_token;
    }
    if (tokenData.error === 'authorization_pending') continue;
    if (tokenData.error === 'slow_down') {
      await sleep(3000);
      continue;
    }
    throw new Error(`授权失败: ${JSON.stringify(tokenData)}`);
  }
  throw new Error('验证码已过期，请重新运行 npm run deploy');
}

async function main() {
  const token = await getToken();

  // 1) 确认身份
  const me = await api(token, 'GET', '/user');
  if (!me.ok) throw new Error(`获取当前用户失败: ${me.status} ${JSON.stringify(me.data)}`);
  const owner = me.data.login;
  log(`已登录 GitHub：${owner}（${me.data.name || ''}）`);

  // 2) 创建或复用公开仓库
  let repo = await api(token, 'GET', `/repos/${owner}/${REPO_NAME}`);
  if (repo.status === 404) {
    log(`仓库 ${owner}/${REPO_NAME} 不存在，正在创建（Public）...`);
    repo = await api(token, 'POST', '/user/repos', {
      name: REPO_NAME,
      description: '全天计划（Day Planner）：按时间轴安排一天的计划，分类、打卡、重叠提醒、模板、离线可用的 PWA',
      private: false,
      has_issues: false,
      has_wiki: false,
      has_projects: false,
      auto_init: false,
    });
    if (!repo.ok) {
      throw new Error(`创建仓库失败: ${repo.status} ${JSON.stringify(repo.data)}`);
    }
    log(`仓库已创建：${repo.data.html_url}`);
  } else if (!repo.ok) {
    throw new Error(`查询仓库失败: ${repo.status} ${JSON.stringify(repo.data)}`);
  } else {
    log(`使用已有仓库：${repo.data.html_url}`);
  }

  // 3) 初始化本地 Git 仓库并通过 SSH 推送（本机 id_ed25519 已验证可登录）
  if (!existsSync(path.join(projectRoot, '.git'))) {
    run('git', ['init', '-b', 'main']);
  }
  const remoteUrl = `git@github.com:${owner}/${REPO_NAME}.git`;
  let remotes = '';
  try {
    remotes = run('git', ['remote']);
  } catch {
    remotes = '';
  }
  if (remotes.split(/\r?\n/).includes('origin')) {
    run('git', ['remote', 'set-url', 'origin', remoteUrl]);
  } else {
    run('git', ['remote', 'add', 'origin', remoteUrl]);
  }

  run('git', ['add', '-A']);
  const pending = run('git', ['status', '--porcelain']);
  if (pending) {
    run('git', ['commit', '-m', 'Deploy 全天计划 PWA to GitHub Pages']);
    log('已创建本地提交');
  } else {
    log('没有需要提交的新改动');
  }

  log('正在推送到 GitHub（SSH）...');
  run('git', ['push', '-u', 'origin', 'main']);
  log('推送完成');

  // 4) 开启 GitHub Pages（main 分支根目录）
  const pagesBody = { source: { branch: 'main', path: '/' } };
  let pages = await api(token, 'GET', `/repos/${owner}/${REPO_NAME}/pages`);
  if (pages.status === 404) {
    pages = await api(token, 'POST', `/repos/${owner}/${REPO_NAME}/pages`, pagesBody);
    if (!pages.ok) {
      throw new Error(`开启 GitHub Pages 失败: ${pages.status} ${JSON.stringify(pages.data)}`);
    }
    log('已开启 GitHub Pages（main 分支根目录）');
  } else if (pages.ok) {
    log('GitHub Pages 已开启，更新为 main / 根目录...');
    const updated = await api(token, 'PUT', `/repos/${owner}/${REPO_NAME}/pages`, pagesBody);
    if (!updated.ok) log('更新 Pages 配置返回:', updated.status, JSON.stringify(updated.data));
  } else {
    throw new Error(`查询 Pages 失败: ${pages.status} ${JSON.stringify(pages.data)}`);
  }

  // 5) 等待 Pages 构建，并验证公网可访问
  const publicUrl = `https://${owner}.github.io/${REPO_NAME}/`;
  log(`等待 GitHub Pages 构建，公网地址：${publicUrl}`);
  const deadline = Date.now() + 6 * 60 * 1000;
  let ready = false;
  while (Date.now() < deadline) {
    await sleep(5000);
    try {
      const res = await fetch(`${publicUrl}?t=${Date.now()}`, {
        headers: { 'User-Agent': 'day-planner-deploy' },
      });
      if (res.ok) {
        const html = await res.text();
        if (html.includes(PAGE_TITLE)) {
          ready = true;
          break;
        }
      }
      log(`Pages 尚未就绪（HTTP ${res.status}），继续等待...`);
    } catch (error) {
      log('检查公网地址暂时失败:', error.message);
    }
  }
  if (!ready) {
    throw new Error(`等待 GitHub Pages 构建超时，请稍后手动访问 ${publicUrl}`);
  }

  for (const rel of [
    'src/main.js',
    'src/planner.js',
    'src/storage.js',
    'styles.css',
    'manifest.webmanifest',
    'sw.js',
    'privacy.html',
    'assets/favicon.svg',
    'assets/icons/icon-192.png',
  ]) {
    const res = await fetch(new URL(rel, publicUrl), {
      headers: { 'User-Agent': 'day-planner-deploy' },
    });
    if (!res.ok) throw new Error(`公网资源 ${rel} 返回 HTTP ${res.status}`);
  }
  log('公网关键资源校验通过（HTML / JS / CSS / manifest / sw / 图标 / 隐私政策）');

  try {
    unlinkSync(TOKEN_FILE);
  } catch {
    /* 忽略删除失败 */
  }
  log(`部署成功 🎉 公网地址：${publicUrl}`);
}

main().catch((error) => {
  const cause = error && error.cause
    ? error.cause.message || error.cause.code || String(error.cause)
    : '';
  console.error('部署失败：', error && error.stack ? error.stack : error, cause ? `\n原因：${cause}` : '');
  process.exit(1);
});
