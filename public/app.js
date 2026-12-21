/* galaxy-collapse WebUI — Crisp Editorial Workbench
 * 无构建、原生 ES 模块；保持全部既有 API 与操作语义。
 */

import { mountRemoteEditor } from './remote-editor.js';

let remoteEditor = null;
let routeVersion = 0;
const state = {
  route: 'queue',
  appState: null,
  settings: null,
  subscriptions: [],
  drafts: [],
  queue: [],
  publications: [],
  logs: [],
  queueFilter: '',
  draftStatus: '',
  draftQuery: '',
  logLevel: '',
  logScope: '',
  logQuery: '',
  editing: null,
  editorMode: 'split',
  previewDevice: 'desktop',
  editorDirty: false,
  settingsDirty: false,
  activeSettingsSection: 'subscriptions',
  loading: false,
};

const ROUTES = ['queue', 'drafts', 'announcements', 'manual', 'post', 'atlas', 'logs', 'settings'];

const ROUTE_LABELS = {
  queue: '发布队列',
  drafts: '草稿',
  announcements: '公告',
  manual: '手工加入',
  post: '帖子编辑器',
  atlas: '图鉴编辑器',
  logs: '日志',
  settings: '设置',
};

const STATUS_LABELS = {
  DRAFT: ['草稿', ''],
  REVIEWING: ['审核中', 'info'],
  APPROVED: ['已通过', 'ok'],
  REJECTED: ['已拒绝', 'danger'],
  NEEDS_REVIEW: ['待人工', 'warn'],
  QUEUED: ['排队中', 'soft'],
  PUBLISHING: ['发布中', 'info'],
  PUBLISHED: ['已发布', 'ok'],
  FAILED: ['失败', 'danger'],
  CANCELLED: ['已取消', ''],
  MANUAL: ['手工', ''],
};

const QUEUE_LABELS = {
  QUEUED: ['排队中', 'soft'],
  PUBLISHING: ['发布中', 'info'],
  PUBLISHED: ['已发布', 'ok'],
  FAILED: ['失败', 'danger'],
  CANCELLED: ['已取消', ''],
};

const DRAFT_TAB_ORDER = [
  ['', '全部'],
  ['DRAFT', '草稿'],
  ['REVIEWING', '审核中'],
  ['NEEDS_REVIEW', '待人工'],
  ['APPROVED', '已通过'],
  ['QUEUED', '排队中'],
  ['PUBLISHED', '已发布'],
  ['REJECTED', '已拒绝'],
  ['FAILED', '失败'],
];

const QUEUE_TAB_ORDER = [
  ['', '全部'],
  ['QUEUED', '排队中'],
  ['PUBLISHING', '发布中'],
  ['PUBLISHED', '已发布'],
  ['FAILED', '失败'],
  ['CANCELLED', '已取消'],
];

const SETTINGS_SECTIONS = [
  ['subscriptions', '订阅账号'],
  ['gamekee', 'GameKee 目标'],
  ['schedule', '发布调度'],
  ['review', '自动审核'],
  ['announcements', '公告与代理'],
];

const $ = selector => document.querySelector(selector);

const esc = value => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

const safeHref = url => (/^https?:\/\//i.test(String(url ?? '')) ? esc(url) : '');

const fmtTime = ms => (ms ? new Date(ms).toLocaleString('zh-CN', { hour12: false }) : '—');

function countMarkdownImages(md) {
  const matches = String(md ?? '').match(/!\[[^\]]*\]\([^)]+\)/g);
  return matches ? matches.length : 0;
}

function countChars(md) {
  return String(md ?? '').replace(/\s+/g, '').length;
}

function badge(text, cls = '') {
  return `<span class="badge ${cls}">${esc(text)}</span>`;
}

function statusBadge(status) {
  const [label, cls] = STATUS_LABELS[status] ?? [status, ''];
  return badge(label, cls);
}

function queueBadge(status) {
  const [label, cls] = QUEUE_LABELS[status] ?? [status, ''];
  return badge(label, cls);
}

function formatInterval(seconds) {
  const value = Number(seconds) || 0;
  if (value <= 0) return '—';
  if (value % 3600 === 0) return `${value / 3600} 小时`;
  if (value % 60 === 0) return `${value / 60} 分钟`;
  return `${value} 秒`;
}

async function api(path, { method = 'GET', body } = {}) {
  const binary = body instanceof Blob;
  const response = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': binary ? 'application/octet-stream' : 'application/json' },
    body: binary ? body : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error?.message || `请求失败（HTTP ${response.status}）`);
    error.code = data?.error?.code;
    error.details = data?.error?.details;
    throw error;
  }
  return data;
}

function toast(message, kind = '', url = '') {
  const wrap = $('#toasts');
  const node = document.createElement('div');
  node.className = `toast ${kind}`;
  node.textContent = message;
  if (/^https:\/\/www\.gamekee\.com\//.test(String(url ?? ''))) {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = '打开文章 →';
    node.appendChild(link);
  }
  wrap.appendChild(node);
  setTimeout(() => {
    node.style.opacity = '0';
    node.style.transition = 'opacity .2s ease';
    setTimeout(() => node.remove(), 220);
  }, kind === 'error' ? 5200 : 3200);
}

function syncThemeUi() {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  const toggle = $('#theme-toggle');
  const label = $('#theme-label');
  if (toggle) {
    const nextLabel = theme === 'dark' ? '切换到浅色主题' : '切换到深色主题';
    toggle.setAttribute('aria-label', nextLabel);
    toggle.setAttribute('title', nextLabel);
  }
  if (label) label.textContent = theme === 'dark' ? '深墨深色' : '纸感浅色';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#121210' : '#f6f3ec');
}

function setBusy(busy) {
  state.loading = busy;
  for (const button of document.querySelectorAll('[data-action]')) {
    if (button.dataset.keepEnabled) continue;
    button.disabled = busy;
  }
}

function insertMarkdownSnippet(textarea, kind) {
  if (!textarea) return;
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? start;
  const selected = textarea.value.slice(start, end);
  let replacement = '';
  let selectOffset = null;

  switch (kind) {
    case 'h2':
      replacement = `## ${selected || '小节标题'}`;
      break;
    case 'h3':
      replacement = `### ${selected || '三级标题'}`;
      break;
    case 'bold':
      replacement = `**${selected || '加粗文字'}**`;
      selectOffset = selected ? null : [2, 6];
      break;
    case 'italic':
      replacement = `*${selected || '斜体文字'}*`;
      selectOffset = selected ? null : [1, 5];
      break;
    case 'quote':
      replacement = (selected || '引用内容').split('\n').map(line => `> ${line}`).join('\n');
      break;
    case 'list':
      replacement = (selected || '列表项一\n列表项二').split('\n').map(line => `- ${line}`).join('\n');
      break;
    case 'code':
      replacement = selected.includes('\n') ? `\`\`\`\n${selected}\n\`\`\`` : `\`${selected || '代码'}\``;
      break;
    case 'link':
      replacement = `[${selected || '链接标题'}](https://)`;
      break;
    case 'hr':
      replacement = '\n\n---\n\n';
      break;
    default:
      return;
  }

  textarea.focus();
  textarea.setRangeText(replacement, start, end, 'end');
  if (selectOffset) {
    textarea.setSelectionRange(start + selectOffset[0], start + selectOffset[1]);
  }
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

function renderMdToolbar(targetId) {
  return `<div class="md-toolbar" role="toolbar" aria-label="Markdown 格式工具">
    <button class="md-btn" type="button" data-md-target="${targetId}" data-md-kind="h2" title="二级标题">H2</button>
    <button class="md-btn" type="button" data-md-target="${targetId}" data-md-kind="h3" title="三级标题">H3</button>
    <span class="md-sep" aria-hidden="true"></span>
    <button class="md-btn" type="button" data-md-target="${targetId}" data-md-kind="bold" title="粗体">B</button>
    <button class="md-btn" type="button" data-md-target="${targetId}" data-md-kind="italic" title="斜体" style="font-style:italic">I</button>
    <button class="md-btn" type="button" data-md-target="${targetId}" data-md-kind="code" title="代码">&lt;/&gt;</button>
    <span class="md-sep" aria-hidden="true"></span>
    <button class="md-btn" type="button" data-md-target="${targetId}" data-md-kind="quote" title="引用">“ ”</button>
    <button class="md-btn" type="button" data-md-target="${targetId}" data-md-kind="list" title="列表">• 列表</button>
    <button class="md-btn" type="button" data-md-target="${targetId}" data-md-kind="link" title="链接">链接</button>
    <button class="md-btn" type="button" data-md-target="${targetId}" data-md-kind="hr" title="分割线">—</button>
  </div>`;
}

// ------------------------------------------------------------------ routing

function currentRoute() {
  const raw = location.hash.replace(/^#\/?/, '').split('?')[0];
  return ROUTES.includes(raw) ? raw : 'queue';
}

function renderNav() {
  for (const link of document.querySelectorAll('[data-route]')) {
    const active = link.dataset.route === state.route;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const crumb = $('#crumb');
  if (crumb) crumb.textContent = ROUTE_LABELS[state.route] || ROUTE_LABELS.queue;

  const s = state.appState;
  const qCounts = s?.queueCounts || {};
  const dCounts = s?.draftCounts || {};
  const queueBadgeCount = (qCounts.QUEUED || 0) + (qCounts.PUBLISHING || 0) + (qCounts.FAILED || 0);
  const draftBadgeCount = (dCounts.DRAFT || 0) + (dCounts.NEEDS_REVIEW || 0) + (dCounts.REVIEWING || 0);

  const qEl = document.querySelector('[data-nav-count="queue"]');
  if (qEl) {
    qEl.textContent = String(queueBadgeCount);
    qEl.hidden = queueBadgeCount === 0;
  }
  const dEl = document.querySelector('[data-nav-count="drafts"]');
  if (dEl) {
    dEl.textContent = String(draftBadgeCount);
    dEl.hidden = draftBadgeCount === 0;
  }
}

async function loadRoute(quiet = false) {
  if (remoteEditor && state.route === currentRoute()) return;
  const version = ++routeVersion;
  state.route = currentRoute();
  renderNav();
  try {
    if (state.route === 'atlas' || state.route === 'post') {
      await Promise.all([loadState(), state.route === 'post' ? loadPublications() : null]);
      if (version !== routeVersion) return;
      remoteEditor = mountRemoteEditor($('#view'), { kind: state.route, api, esc, toast, publications: state.publications, alias: state.appState.publish.alias });
    } else if (state.route === 'queue') {
      await Promise.all([loadState(), loadQueue(), loadPublications()]);
      if (version !== routeVersion) return;
      renderQueue();
    } else if (state.route === 'drafts') {
      await Promise.all([loadState(), loadDrafts()]);
      if (version !== routeVersion) return;
      renderDrafts();
    } else if (state.route === 'logs') {
      await Promise.all([loadState().catch(() => {}), loadLogs()]);
      if (version !== routeVersion) return;
      renderLogs();
    } else if (state.route === 'announcements') {
      await loadState();
      if (version !== routeVersion) return;
      await renderAnnouncements();
    } else if (state.route === 'settings') {
      await Promise.all([loadState(), loadSettings(), loadSubscriptions()]);
      if (version !== routeVersion) return;
      state.settingsDirty = false;
      renderSettings();
    } else {
      await loadState();
      if (version !== routeVersion) return;
      renderManual();
    }
    renderStatusChips();
  } catch (error) {
    if (version !== routeVersion) return;
    if (!quiet) toast(error.message, 'error');
    $('#view').innerHTML = `<div class="notice danger">加载失败：${esc(error.message)}</div>`;
  }
}

async function loadState() {
  state.appState = await api('/api/state');
}

async function loadQueue() {
  state.queue = (await api('/api/queue?limit=200')).items;
}

async function loadPublications() {
  try {
    state.publications = (await api('/api/publications?limit=15')).items || [];
  } catch {
    state.publications = [];
  }
}

async function loadDrafts() {
  const query = state.draftStatus ? `?status=${encodeURIComponent(state.draftStatus)}&limit=100` : '?limit=100';
  state.drafts = (await api(`/api/drafts${query}`)).items;
}

async function loadLogs() {
  const params = new URLSearchParams();
  if (state.logLevel) params.set('level', state.logLevel);
  if (state.logScope) params.set('scope', state.logScope);
  if (state.logQuery) params.set('q', state.logQuery);
  params.set('limit', '150');
  state.logs = (await api(`/api/logs?${params}`)).items;
}

async function loadSettings() {
  state.settings = (await api('/api/settings')).values;
}

async function loadSubscriptions() {
  state.subscriptions = (await api('/api/subscriptions')).items;
}

// ------------------------------------------------------------------ chrome

function renderStatusChips() {
  const s = state.appState;
  const board = $('#status-chips');
  const topQuota = $('#top-quota');
  const topSync = $('#top-sync');
  if (!s) {
    if (board) board.innerHTML = '';
    if (topQuota) topQuota.hidden = true;
    if (topSync) topSync.hidden = true;
    return;
  }
  const source = s.source || {};
  const count = source.count ?? (source.subscriptions || []).length;
  const cookies = s.cookies || {};
  const gamekee = cookies.gamekee || {};
  const bili = cookies.bilibili || {};
  const gate = s.gate || {};
  const details = gate.details || {};
  const queueOk = Boolean(gate.allowed);
  const queueLabel = queueOk ? '可发布' : (details.paused ? '已暂停' : '受限');
  const queueCls = queueOk ? 'ok' : 'warn';

  if (board) {
    board.innerHTML = [
      { key: '订阅源', val: `${count} 个${source.autoSync ? ' · 自动' : ''}`, cls: count ? 'soft' : 'warn' },
      { key: '队列', val: queueLabel, cls: queueCls },
      { key: 'GameKee', val: gamekee.valid ? '已登录' : '未就绪', cls: gamekee.valid ? 'ok' : 'danger' },
      { key: 'B 站', val: bili.hasSessdata ? 'Cookie' : '匿名', cls: bili.hasSessdata ? 'ok' : '' },
    ].map(row => `
      <div class="status-row">
        <span class="status-row-key"><span class="status-dot ${row.cls}" aria-hidden="true"></span>${esc(row.key)}</span>
        <span class="status-row-val ${row.cls}">${esc(row.val)}</span>
      </div>
    `).join('');
  }

  if (topQuota) {
    topQuota.textContent = `今日 ${details.publishedToday ?? 0} / ${details.dailyLimit ?? 0}`;
    topQuota.hidden = false;
  }
  if (topSync) {
    topSync.hidden = !s.syncRunning;
  }
  renderNav();
}

// ------------------------------------------------------------------ queue view

function renderQueue() {
  const s = state.appState;
  const gate = s.gate || {};
  const details = gate.details || {};
  const publishedToday = details.publishedToday ?? 0;
  const dailyLimit = details.dailyLimit ?? 0;
  const ratio = dailyLimit > 0 ? Math.min(100, Math.round((publishedToday / dailyLimit) * 100)) : 0;
  const qCounts = s.queueCounts || {};

  const pauseButton = details.paused
    ? '<button class="btn ok" type="button" data-action="resume">恢复队列</button>'
    : '<button class="btn" type="button" data-action="pause">暂停队列</button>';
  const gateNotice = gate.allowed
    ? ''
    : `<div class="notice ${details.paused ? 'warn' : 'info'}">
        <span><strong>自动发布已暂缓：</strong>${esc(gate.reason || '当前不满足发布条件')}</span>
        ${details.paused ? '<button class="btn sm ok" type="button" data-action="resume">立即恢复</button>' : '<a class="btn sm" href="#/settings">调整调度</a>'}
      </div>`;

  const queueTotals = { '': state.queue.length };
  for (const item of state.queue) {
    queueTotals[item.state] = (queueTotals[item.state] || 0) + 1;
  }
  const filteredQueue = state.queueFilter
    ? state.queue.filter(item => item.state === state.queueFilter)
    : state.queue;

  const tabsHtml = QUEUE_TAB_ORDER.map(([value, label]) => {
    const count = queueTotals[value] || 0;
    const active = state.queueFilter === value;
    return `<button class="tab-btn ${active ? 'active' : ''}" type="button" data-queue-filter="${value}">
      ${esc(label)}<span class="tab-count">${count}</span>
    </button>`;
  }).join('');

  const rows = filteredQueue.map(item => {
    const contentUrl = item.content_id
      ? `https://www.gamekee.com/${encodeURIComponent(s.publish.alias)}/${encodeURIComponent(item.content_id)}.html`
      : '';
    const actions = [];
    if (item.state === 'QUEUED' || item.state === 'FAILED') {
      actions.push(`<button class="btn sm primary" type="button" data-action="queue-publish" data-id="${item.id}">立即发布</button>`);
    }
    if (item.state === 'FAILED') {
      actions.push(`<button class="btn sm" type="button" data-action="queue-retry" data-id="${item.id}">重试</button>`);
    }
    if (item.state === 'QUEUED' || item.state === 'FAILED') {
      actions.push(`<button class="btn sm danger" type="button" data-action="queue-cancel" data-id="${item.id}">取消</button>`);
    }
    if (item.draft_id) {
      actions.push(`<button class="btn sm ghost" type="button" data-action="draft-edit" data-id="${item.draft_id}">查看</button>`);
    }
    if (item.state === 'PUBLISHED' && contentUrl) {
      actions.push(`<a class="btn sm" target="_blank" rel="noopener" href="${contentUrl}">打开文章</a>`);
    }
    return `<tr>
      <td class="mono col-id">#${item.id}</td>
      <td>
        <div class="title">${esc(item.draft_title || '（草稿已删除）')}</div>
        <div class="meta">草稿 #${item.draft_id}${item.published_at ? ` · 发布于 ${esc(fmtTime(item.published_at))}` : ''}${item.content_id ? ` · GameKee #${esc(item.content_id)}` : ''}</div>
      </td>
      <td>${queueBadge(item.state)}</td>
      <td class="mono col-num">${item.attempts ?? 0}</td>
      <td><div class="reason">${item.last_error ? esc(item.last_error) : '<span class="muted">—</span>'}</div></td>
      <td><div class="actions">${actions.join('') || '<span class="muted">—</span>'}</div></td>
    </tr>`;
  }).join('');

  const pubRows = state.publications.map(pub => {
    const href = safeHref(pub.url);
    return `<tr>
      <td class="mono col-id">#${esc(pub.content_id)}</td>
      <td>
        <div class="title">${href ? `<a class="title-link" href="${href}" target="_blank" rel="noopener">${esc(pub.draft_title || `文章 #${pub.content_id}`)}</a>` : esc(pub.draft_title || `文章 #${pub.content_id}`)}</div>
        <div class="meta">草稿 #${pub.draft_id} · 最近推送 ${esc(fmtTime(pub.last_pushed_at || pub.updated_at))}</div>
      </td>
      <td>${statusBadge(pub.state || 'PUBLISHED')}</td>
      <td>
        <div class="actions">
          ${href ? `<a class="btn sm" href="${href}" target="_blank" rel="noopener">打开</a>` : ''}
          <a class="btn sm" href="#/post?id=${encodeURIComponent(pub.content_id)}">编辑原帖</a>
          <button class="btn sm" type="button" data-action="draft-edit" data-id="${pub.draft_id}">编辑草稿</button>
          <button class="btn sm" type="button" data-action="publication-update" data-id="${pub.id}" data-content-id="${esc(pub.content_id)}">覆盖更新</button>
        </div>
      </td>
    </tr>`;
  }).join('');

  $('#view').innerHTML = `
    <div class="page-head">
      <div>
        <div class="page-eyebrow">ISSUE · DISPATCH QUEUE</div>
        <h1>发布队列</h1>
        <p>审核通过的稿件在此按时间窗口、最小间隔与每日限额依次发布到 GameKee。</p>
      </div>
      <div class="toolbar">
        <button class="btn primary" type="button" data-action="sync">立即同步 B 站</button>
        ${pauseButton}
        <button class="btn" type="button" data-action="refresh">刷新</button>
      </div>
    </div>

    ${gateNotice}

    <div class="kpi-strip">
      <div class="kpi-cell">
        <div class="kpi-label">
          <span>今日配额</span>
          <span class="mono">${ratio}%</span>
        </div>
        <div class="kpi-value">${publishedToday}<span class="denom">/ ${dailyLimit}</span></div>
        <div class="kpi-progress"><div class="kpi-progress-bar ${publishedToday >= dailyLimit && dailyLimit > 0 ? '' : 'ok'}" style="width:${ratio}%"></div></div>
        <div class="kpi-hint">${esc(details.timeZone || '本地')} · ${esc(details.localTime || '—')}</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">
          <span>发布窗口</span>
          ${badge(details.inWindow ? '窗口内' : '窗口外', details.inWindow ? 'ok' : '')}
        </div>
        <div class="kpi-value text-mode">${esc(details.windowStart || '—')} – ${esc(details.windowEnd || '—')}</div>
        <div class="kpi-hint">最小发布间隔 ${esc(formatInterval(details.intervalSeconds))}</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label"><span>队列分布</span><span class="mono">${state.queue.length} 项</span></div>
        <div class="kpi-breakdown">
          <span>排队 <strong>${qCounts.QUEUED || 0}</strong></span>
          <span>发布中 <strong>${qCounts.PUBLISHING || 0}</strong></span>
          <span>失败 <strong>${qCounts.FAILED || 0}</strong></span>
          <span>已发 <strong>${qCounts.PUBLISHED || 0}</strong></span>
        </div>
        <div class="kpi-hint">失败自动退避重试（最多 3 次）</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label"><span>自动化策略</span><span class="mono">editor=${s.publish.editorType}</span></div>
        <div class="kpi-breakdown">
          <span>自动发布 <strong style="color:${s.publish.autoPublish ? 'var(--ok)' : 'var(--muted)'}">${s.publish.autoPublish ? '开' : '关'}</strong></span>
          <span>自动审核 <strong style="color:${s.publish.autoReview ? 'var(--ok)' : 'var(--muted)'}">${s.publish.autoReview ? '开' : '关'}</strong></span>
        </div>
        <div class="kpi-hint">${s.syncRunning ? '正在同步 B 站…' : `上次同步：${esc(fmtTime(s.source.lastSyncAt))}`}</div>
      </div>
    </div>

    <div class="card">
      <header class="with-tabs">
        <div class="tab-strip" role="tablist" aria-label="队列状态筛选">${tabsHtml}</div>
        <div class="head-tools">
          <span class="sub">${s.syncRunning ? '同步进行中…' : `共 ${filteredQueue.length} 项`}</span>
        </div>
      </header>
      <div class="table-wrap">
        ${filteredQueue.length ? `<table>
          <thead><tr><th class="col-id">ID</th><th>稿件标题</th><th>状态</th><th class="col-num">尝试</th><th>最近错误</th><th>操作</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>` : `<div class="empty">
          <strong>${state.queueFilter ? '该状态下暂无队列项' : '队列为空'}</strong>
          ${state.queueFilter ? '可以切换到「全部」查看历史记录。' : '审核通过的内容会自动进入此处，也可以前往「草稿」手动入队。'}
          <div class="actions">
            ${state.queueFilter ? '<button class="btn sm" type="button" data-queue-filter="">查看全部</button>' : '<a class="btn sm" href="#/drafts">查看草稿</a><a class="btn sm primary" href="#/manual">手工加入</a>'}
          </div>
        </div>`}
      </div>
    </div>

    ${state.publications.length ? `
    <div class="card">
      <header>
        <h2>已发布文章记录</h2>
        <span class="sub">最近 ${state.publications.length} 条 · 支持覆盖更新</span>
      </header>
      <div class="table-wrap">
        <table>
          <thead><tr><th class="col-id">ID</th><th>标题</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>${pubRows}</tbody>
        </table>
      </div>
    </div>` : ''}
  `;
}

// ------------------------------------------------------------------ drafts view

function getVisibleDrafts() {
  const q = state.draftQuery.trim().toLowerCase();
  return q
    ? state.drafts.filter(d => [d.title, d.sourceAuthor, d.sourceKind, d.review?.reason, `#${d.id}`]
      .some(field => String(field ?? '').toLowerCase().includes(q)))
    : state.drafts;
}

function buildDraftsTableHtml() {
  const q = state.draftQuery.trim().toLowerCase();
  const visible = getVisibleDrafts();
  if (!visible.length) {
    return `<div class="empty">
      <strong>${q || state.draftStatus ? '没有匹配的草稿' : '还没有草稿'}</strong>
      ${q || state.draftStatus ? '请尝试调整筛选条件或清空搜索关键字。' : '点击「立即同步」抓取 B 站内容，或前往「手工加入」粘贴链接。'}
      <div class="actions">
        ${q || state.draftStatus ? '<button class="btn sm" type="button" data-action="draft-clear-filter">清空筛选</button>' : '<a class="btn sm primary" href="#/manual">手工加入</a>'}
      </div>
    </div>`;
  }

  const rows = visible.map(draft => {
    const review = draft.review;
    const reason = review?.reason ? `<div class="meta">${esc(review.stage || 'review')} · ${esc(review.reason)}</div>` : '';
    const sourceUrl = safeHref(draft.sourceUrl);
    const sourceTag = sourceUrl
      ? `<a class="source-tag" href="${sourceUrl}" target="_blank" rel="noopener">${esc(draft.sourceKind || 'source')} ↗</a>`
      : `<span class="source-tag">${esc(draft.sourceKind || 'manual')}</span>`;

    const actions = [
      `<button class="btn sm" type="button" data-action="draft-edit" data-id="${draft.id}">编辑</button>`,
    ];
    if (draft.status !== 'PUBLISHED') {
      actions.push(`<button class="btn sm ghost" type="button" data-action="draft-review" data-id="${draft.id}">审核</button>`);
      if (draft.status !== 'APPROVED') actions.push(`<button class="btn sm ok" type="button" data-action="draft-approve" data-id="${draft.id}">通过</button>`);
      actions.push(`<button class="btn sm danger" type="button" data-action="draft-reject" data-id="${draft.id}">拒绝</button>`);
      if (['APPROVED', 'DRAFT', 'FAILED'].includes(draft.status)) actions.push(`<button class="btn sm" type="button" data-action="draft-queue" data-id="${draft.id}">入队</button>`);
      actions.push(`<button class="btn sm primary" type="button" data-action="draft-publish" data-id="${draft.id}">发布</button>`);
    } else {
      actions.push(`<button class="btn sm" type="button" data-action="draft-update" data-id="${draft.id}">覆盖更新</button>`);
    }
    return `<tr>
      <td class="mono col-id">#${draft.id}</td>
      <td>
        <div class="title"><a class="title-link" href="#" data-action="draft-edit" data-id="${draft.id}">${esc(draft.title || '（无标题）')}</a></div>
        <div class="meta">${sourceTag}${draft.sourceAuthor ? ` · ${esc(draft.sourceAuthor)}` : ''}</div>
      </td>
      <td>${statusBadge(draft.status)}${reason}</td>
      <td class="mono col-num">${(draft.images || []).length}</td>
      <td class="mono col-time">${esc(fmtTime(draft.updatedAt))}</td>
      <td><div class="actions">${actions.join('')}</div></td>
    </tr>`;
  }).join('');

  return `<table>
    <thead><tr><th class="col-id">ID</th><th>标题与来源</th><th>状态 / 审核结论</th><th class="col-num">图</th><th class="col-time">更新时间</th><th>操作</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function renderDrafts() {
  const counts = state.appState?.draftCounts || {};
  const totalAll = Object.values(counts).reduce((sum, n) => sum + (Number(n) || 0), 0);

  const tabsHtml = DRAFT_TAB_ORDER.map(([value, label]) => {
    const count = value ? (counts[value] || 0) : (totalAll || state.drafts.length);
    const active = state.draftStatus === value;
    return `<button class="tab-btn ${active ? 'active' : ''}" type="button" data-draft-status="${value}">
      ${esc(label)}<span class="tab-count">${count}</span>
    </button>`;
  }).join('');

  $('#view').innerHTML = `
    <div class="page-head">
      <div>
        <div class="page-eyebrow">COPY DESK · DRAFTS</div>
        <h1>草稿</h1>
        <p>每篇草稿均为可编辑 Markdown；修改正文后会重置审核状态，确认无误即可入队或立即发布。</p>
      </div>
      <div class="toolbar">
        <a class="btn" href="#/manual">手工撰稿</a>
        <button class="btn primary" type="button" data-action="sync">立即同步</button>
        <button class="btn" type="button" data-action="refresh">刷新</button>
      </div>
    </div>
    <div class="card">
      <header class="with-tabs">
        <div class="tab-strip" role="tablist" aria-label="草稿状态筛选">${tabsHtml}</div>
        <div class="head-tools">
          <input id="draft-search" class="search-input" type="search" placeholder="筛选标题 / 作者 / 理由…" value="${esc(state.draftQuery)}">
        </div>
      </header>
      <div class="table-wrap" id="drafts-table-wrap">${buildDraftsTableHtml()}</div>
    </div>
  `;
}

// ------------------------------------------------------------------ announcements view

async function renderAnnouncements() {
  const data = await api('/api/announcements');
  if (state.route !== 'announcements') return;
  const schedule = data.schedule || {};
  const nextText = schedule.autoSync
    ? (schedule.nextSyncAt && schedule.nextSyncAt > Date.now() ? fmtTime(schedule.nextSyncAt) : '等待抓取')
    : '—';
  const scheduleText = schedule.autoSync
    ? `定时抓取已开启 · 每 ${formatInterval(schedule.intervalSeconds)} · 下次 ${nextText}`
    : '定时抓取已关闭（可在设置中开启）';

  const sourceCards = data.sources.map(source => `
    <div class="card source-card">
      <header>
        <h2>${esc(source.label)}</h2>
        ${badge(source.enabled ? '已启用' : '已暂停', source.enabled ? 'ok' : 'warn')}
      </header>
      <div class="body">
        <dl class="source-stats">
          <dt>上次同步</dt><dd>${esc(fmtTime(source.lastSyncAt))}</dd>
          <dt>下次抓取</dt><dd>${esc(source.nextSyncAt ? fmtTime(source.nextSyncAt) : '—')}</dd>
          <dt>上次新增</dt><dd>${Number(source.lastCount) || 0} 条</dd>
        </dl>
        ${source.lastError ? `<div class="source-error">${esc(source.lastError)}</div>` : ''}
        <div class="source-card-foot">
          <button class="btn sm" type="button" data-action="announcement-toggle" data-key="${esc(source.key)}" data-enabled="${!source.enabled}">${source.enabled ? '暂停' : '启用'}</button>
          <button class="btn sm primary" type="button" data-action="announcement-sync" data-key="${esc(source.key)}" ${source.enabled ? '' : 'disabled'}>立即同步</button>
        </div>
      </div>
    </div>
  `).join('');

  const recentRows = data.recent.map(d => {
    const pubUrl = safeHref(d.publicationUrl);
    return `<tr>
      <td class="mono col-id">#${d.id}</td>
      <td><div class="title"><a class="title-link" href="#" data-action="draft-edit" data-id="${d.id}">${esc(d.title)}</a></div></td>
      <td><span class="source-tag">${esc(d.source_author || d.sourceAuthor || '—')}</span></td>
      <td>${statusBadge(d.status)}</td>
      <td class="mono col-time">${esc(fmtTime(d.created_at))}</td>
      <td><div class="actions">
        <button class="btn sm" type="button" data-action="draft-edit" data-id="${d.id}">编辑/预览</button>
        ${pubUrl ? `<a class="btn sm" href="${pubUrl}" target="_blank" rel="noopener">打开文章</a>` : ''}
      </div></td>
    </tr>`;
  }).join('');

  $('#view').innerHTML = `
    <div class="page-head">
      <div>
        <div class="page-eyebrow">WIRE · ANNOUNCEMENTS</div>
        <h1>公告</h1>
        <p>按设置时区同步今日及之后的官方公告；日服与国际服自动调用 AI 翻译。</p>
        <div class="meta">${esc(scheduleText)}${schedule.running ? ' · 正在抓取…' : ''}</div>
      </div>
      <div class="toolbar">
        <a class="btn" href="#/settings">代理与翻译设置</a>
        <button class="btn primary" type="button" data-action="announcement-sync-all">同步全部公告源</button>
      </div>
    </div>

    <div class="grid-3">${sourceCards}</div>

    <div class="card">
      <header>
        <h2>最近公告草稿</h2>
        <span class="sub">共 ${data.recent.length} 条</span>
      </header>
      <div class="table-wrap">
        ${data.recent.length ? `<table>
          <thead><tr><th class="col-id">ID</th><th>标题</th><th>源</th><th>状态</th><th class="col-time">创建时间</th><th>操作</th></tr></thead>
          <tbody>${recentRows}</tbody>
        </table>` : '<div class="empty"><strong>暂无公告草稿</strong>点击上方「同步全部公告源」即可抓取最新公告。</div>'}
      </div>
    </div>
  `;
}

// ------------------------------------------------------------------ logs view

function renderLogs() {
  const levels = [
    ['', '全部'],
    ['debug', 'DEBUG'],
    ['info', 'INFO'],
    ['warn', 'WARN'],
    ['error', 'ERROR'],
  ];
  const scopes = ['', 'system', 'sync', 'review', 'publish', 'editor', 'queue', 'http', 'auth'];

  const tabsHtml = levels.map(([value, label]) => `
    <button class="tab-btn ${state.logLevel === value ? 'active' : ''}" type="button" data-log-level="${value}">${label}</button>
  `).join('');

  const rows = state.logs.map(log => {
    const levelCls = log.level === 'error' ? 'danger' : log.level === 'warn' ? 'warn' : log.level === 'info' ? 'info' : '';
    return `<tr>
      <td class="mono col-time">${esc(fmtTime(log.ts))}</td>
      <td>${badge(log.level, levelCls)}</td>
      <td class="mono">${esc(log.scope)}</td>
      <td class="log-event">${esc(log.event)}</td>
      <td class="log-message">
        ${esc(log.message)}
        ${log.details ? `<details><summary>展开详情</summary><pre class="log-details">${esc(JSON.stringify(log.details, null, 2))}</pre></details>` : ''}
      </td>
    </tr>`;
  }).join('');

  $('#view').innerHTML = `
    <div class="page-head">
      <div>
        <div class="page-eyebrow">JOURNAL · SYSTEM LOGS</div>
        <h1>日志</h1>
        <p>同步、审核、发布与队列的关键运行事件；凭证与 Cookie 已自动脱敏。</p>
      </div>
      <div class="toolbar">
        <button class="btn" type="button" data-action="log-refresh">刷新</button>
        <button class="btn ghost" type="button" data-action="log-clear-filter">清空筛选</button>
      </div>
    </div>
    <div class="card">
      <header class="with-tabs">
        <div class="tab-strip" role="tablist" aria-label="日志级别筛选">${tabsHtml}</div>
        <div class="head-tools">
          <div class="filters">
            <select id="log-scope" aria-label="模块筛选">${scopes.map(scope => `<option value="${scope}" ${state.logScope === scope ? 'selected' : ''}>${scope || '全部模块'}</option>`).join('')}</select>
            <input id="log-query" type="search" placeholder="搜索关键字，回车查询…" value="${esc(state.logQuery)}">
          </div>
        </div>
      </header>
      <div class="table-wrap">
        ${state.logs.length ? `<table>
          <thead><tr><th class="col-time">时间</th><th>级别</th><th>模块</th><th>事件</th><th>内容</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>` : '<div class="empty"><strong>没有匹配日志</strong>运行同步或发布后这里会记录事件。</div>'}
      </div>
    </div>
  `;
}

// ------------------------------------------------------------------ manual view

function renderManual() {
  $('#view').innerHTML = `
    <div class="page-head">
      <div>
        <div class="page-eyebrow">COMPOSER · MANUAL INTAKE</div>
        <h1>手工加入</h1>
        <p>导入单篇 B 站专栏 / 图文链接，或直接在右侧撰写一篇 Markdown 草稿。</p>
      </div>
    </div>
    <form id="manual-form">
      <div class="grid-2">
        <div>
          <div class="card">
            <header>
              <h2>方式一：从 B 站导入</h2>
              <span class="sub">优先使用</span>
            </header>
            <div class="body">
              <div class="field">
                <label for="manual-url">链接或 ID</label>
                <input id="manual-url" name="url" type="text" placeholder="https://www.bilibili.com/read/cv123 或 opus/456">
                <span class="help">支持 read/cv、opus 链接；若输入纯数字 ID，请指定下方类型。</span>
              </div>
              <div class="field" style="margin-top:14px">
                <label for="manual-kind">类型（仅纯数字 ID 时生效）</label>
                <select id="manual-kind" name="kind">
                  <option value="auto">自动识别</option>
                  <option value="article">专栏（article）</option>
                  <option value="opus">图文动态（opus）</option>
                </select>
              </div>
              <div class="manual-tips">
                <strong>导入说明</strong>
                <ul>
                  <li>两者同时填写时，以「B 站链接 / ID」为准。</li>
                  <li>若该链接已存在草稿，将直接复用并提示。</li>
                  <li>图片在发布时自动转存到 GameKee OBS。</li>
                  <li>视频链接暂不支持，请改用专栏或图文动态。</li>
                </ul>
              </div>
              <div id="manual-result"></div>
            </div>
          </div>
        </div>

        <div class="card">
          <header>
            <h2>方式二：直接撰稿（Markdown）</h2>
            <span class="sub">创建后按设置自动审核</span>
          </header>
          <div class="body">
            <div class="grid">
              <div class="field">
                <label for="manual-title">标题</label>
                <input id="manual-title" name="title" type="text" placeholder="留空则自动取正文第一行">
              </div>
              <div class="field">
                <label for="manual-author">作者（可选）</label>
                <input id="manual-author" name="author" type="text" placeholder="署名">
              </div>
            </div>
            <div class="field" style="margin-top:14px">
              <label for="manual-markdown">正文 Markdown</label>
              <div>
                ${renderMdToolbar('manual-markdown')}
                <textarea id="manual-markdown" name="markdown" rows="13" placeholder="支持标题、列表、引用、**粗体**、[链接](https://…) 与 ![图片](https://…)"></textarea>
              </div>
              <div class="composer-meta">
                <span id="manual-stats">0 字 · 0 图</span>
                <span>填写链接时将忽略此处正文</span>
              </div>
            </div>
            <div class="toolbar" style="margin-top:16px">
              <button class="btn primary" type="submit" data-keep-enabled>创建草稿</button>
              <button class="btn ghost" type="reset">清空表单</button>
            </div>
          </div>
        </div>
      </div>
    </form>
  `;
}

// ------------------------------------------------------------------ settings view

function field({ key, label, type = 'text', help = '', placeholder = '', value, min, max, step, options, secret = false }) {
  const id = `set-${key}`;
  let control;
  if (type === 'select') {
    control = `<select id="${id}" data-setting="${key}">${options.map(([val, text]) => `<option value="${val}" ${String(value) === String(val) ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select>`;
  } else if (type === 'checkbox') {
    return `<div class="field check"><input id="${id}" type="checkbox" data-setting="${key}" ${value ? 'checked' : ''}><label for="${id}">${esc(label)}</label></div>`;
  } else if (type === 'textarea') {
    control = `<textarea id="${id}" data-setting="${key}" rows="5" placeholder="${esc(placeholder)}"${secret ? ' data-secret="1"' : ''}>${esc(value ?? '')}</textarea>`;
  } else {
    control = `<input id="${id}" type="${secret ? 'password' : type}" data-setting="${key}" value="${esc(secret ? '' : (value ?? ''))}" placeholder="${esc(placeholder)}"${min !== undefined ? ` min="${min}"` : ''}${max !== undefined ? ` max="${max}"` : ''}${step !== undefined ? ` step="${step}"` : ''}${secret ? ' data-secret="1" autocomplete="new-password"' : ''}>`;
  }
  return `<div class="field"><label for="${id}">${esc(label)}</label>${control}${help ? `<span class="help">${esc(help)}</span>` : ''}</div>`;
}

function updateSettingsDirtyUi() {
  const bar = $('#settings-save-bar');
  const label = $('#settings-save-state');
  if (bar) bar.classList.toggle('is-dirty', state.settingsDirty);
  if (label) {
    label.classList.toggle('dirty', state.settingsDirty);
    label.innerHTML = `<span class="save-dot" aria-hidden="true"></span>${state.settingsDirty ? '有未保存的设置修改' : '保存后立即生效，无需重启'}`;
  }
}

function renderSettings() {
  const v = state.settings;
  const subs = state.subscriptions || [];
  const rows = subs.map(sub => `<tr>
    <td>
      <div class="title">${esc(sub.name || `mid ${sub.mid}`)}</div>
      <div class="meta mono">mid ${esc(sub.mid)}</div>
    </td>
    <td><span class="source-tag">${sub.mode === 'article' ? '专栏' : '动态'}</span>${sub.includeForwards ? ' <span class="muted">含转发</span>' : ''}</td>
    <td class="mono col-time">${esc(fmtTime(sub.subscribedAt))}</td>
    <td class="mono col-time">${esc(fmtTime(sub.lastSyncAt))}${sub.lastError ? `<div class="meta" style="color:var(--danger)">${esc(sub.lastError)}</div>` : ''}</td>
    <td>${badge(sub.enabled ? '启用' : '暂停', sub.enabled ? 'ok' : 'warn')}</td>
    <td><div class="actions">
      <button class="btn sm primary" type="button" data-action="subscription-sync" data-id="${sub.id}" ${sub.enabled ? '' : 'disabled'}>同步</button>
      <button class="btn sm" type="button" data-action="subscription-toggle" data-id="${sub.id}" data-enabled="${sub.enabled ? '0' : '1'}">${sub.enabled ? '暂停' : '启用'}</button>
      <button class="btn sm danger" type="button" data-action="subscription-delete" data-id="${sub.id}">删除</button>
    </div></td>
  </tr>`).join('');
  const maskedKey = v.aiApiKeySet ? `已保存（${v.aiApiKey || '****'}）` : '未设置';

  const indexNav = SETTINGS_SECTIONS.map(([key, label]) => `
    <button class="settings-nav-link ${state.activeSettingsSection === key ? 'active' : ''}" type="button" data-settings-nav="${key}">${esc(label)}</button>
  `).join('');

  $('#view').innerHTML = `
    <div class="page-head">
      <div>
        <div class="page-eyebrow">PREFERENCES · CONFIGURATION</div>
        <h1>设置</h1>
        <p>所有配置持久化到 SQLite 并即时生效；Cookie 与 API Key 只返回掩码与状态。</p>
      </div>
      <div class="toolbar">
        <button class="btn" type="button" data-action="settings-reload">重新读取</button>
        <button class="btn primary" form="settings-form" type="submit" data-keep-enabled>保存设置</button>
      </div>
    </div>

    <div class="settings-layout">
      <nav class="settings-index" aria-label="设置分组">
        <div class="settings-index-label">配置目录</div>
        ${indexNav}
      </nav>

      <form id="settings-form">
        <div class="card settings-section" id="settings-subscriptions">
          <header><h2>订阅账号</h2><span class="sub">从订阅时刻起抓取全部新动态</span></header>
          <div class="body">
            ${subs.length ? `<div class="table-wrap">
              <table>
                <thead><tr><th>账号</th><th>模式</th><th class="col-time">订阅时间</th><th class="col-time">最近同步</th><th>状态</th><th>操作</th></tr></thead>
                <tbody>${rows}</tbody>
              </table>
            </div>` : `<div class="notice info">还没有订阅账号。添加后，从这一刻起该账号发布的动态/专栏会自动进入草稿流程；订阅前的历史内容请用「手工加入」。</div>`}

            <div class="sub-add-panel">
              <div class="section-title">新增订阅</div>
              <div class="grid" id="subscription-fields">
                <div class="field">
                  <label for="sub-mid">B 站 UID</label>
                  <input id="sub-mid" type="text" inputmode="numeric" placeholder="数字 UID，例如 2">
                </div>
                <div class="field">
                  <label for="sub-name">备注名（可选）</label>
                  <input id="sub-name" type="text" placeholder="例如 碧诗">
                </div>
                <div class="field">
                  <label for="sub-mode">抓取模式</label>
                  <select id="sub-mode">
                    <option value="dynamic">动态（全部类型）</option>
                    <option value="article">专栏</option>
                  </select>
                </div>
                <div class="field check">
                  <input id="sub-forwards" type="checkbox" checked>
                  <label for="sub-forwards">包含转发（保留原正文）</label>
                </div>
              </div>
              <div class="toolbar" style="margin-top:12px">
                <button class="btn primary" type="button" data-action="subscription-add">添加订阅</button>
                <span class="muted">仅处理添加后的新内容；历史内容请单独「手工加入」。</span>
              </div>
            </div>

            ${v.sourceAutoSync ? '' : '<div class="notice warn" style="margin-top:14px">定时同步未开启：新订阅只会在手动点「同步」时抓取。</div>'}

            <div class="section" style="margin-top:18px;padding-top:18px;border-top:1px solid var(--border)">
              <div class="grid">
                ${field({ key: 'sourceAutoSync', label: '定时同步全部订阅', type: 'checkbox', value: v.sourceAutoSync })}
                ${field({ key: 'sourceSyncIntervalSeconds', label: '同步间隔（秒）', type: 'number', value: v.sourceSyncIntervalSeconds, min: 60, max: 86400 })}
                ${field({ key: 'syncMaxNewPerRun', label: '单轮最多新建草稿', type: 'number', value: v.syncMaxNewPerRun, min: 1, max: 200, help: '达到上限时标记 truncated，下一轮继续' })}
                ${field({ key: 'biliCookieFile', label: 'B 站 Cookie 文件（可选）', value: v.biliCookieFile, placeholder: 'Netscape 格式文件路径', help: '配置 SESSDATA 可显著提高抓取稳定性' })}
              </div>
              <div class="toolbar" style="margin-top:12px">
                <button class="btn" type="button" data-action="test-target" data-target="bilibili">测试 B 站连通</button>
                <span class="muted mono">上次同步：${esc(fmtTime(v.lastSyncAt))}</span>
              </div>
            </div>
          </div>
        </div>

        <div class="card settings-section" id="settings-gamekee">
          <header><h2>GameKee 目标</h2><span class="sub">发布到 /ba/editor 的文章格式</span></header>
          <div class="body">
            ${field({ key: 'gamekeeCookieText', label: '直接粘贴 GameKee Cookies（推荐）', type: 'textarea', secret: true, value: '', placeholder: v.gamekeeCookieTextSet ? '已保存（留空表示不修改）' : 'userToken=...; userUid=...; obs_client_params=...（支持 JSON 或 Netscape 格式）', help: '粘贴后优先使用此处；留空则使用下方 Cookie 文件。' })}
            <div class="grid" style="margin-top:14px">
              ${field({ key: 'gamekeeCookieFile', label: 'GameKee Cookie 文件（备选）', value: v.gamekeeCookieFile, placeholder: 'Netscape 导出文件路径' })}
              ${field({ key: 'gamekeeAlias', label: '游戏分区 alias', value: v.gamekeeAlias, placeholder: 'ba' })}
              ${field({ key: 'gamekeeGameId', label: 'game-id', value: v.gamekeeGameId, placeholder: '829' })}
              ${field({ key: 'gamekeeType', label: '文章类型 type', type: 'number', value: v.gamekeeType, min: 1, max: 100, help: '4 = 综合' })}
              ${field({ key: 'gamekeeTag', label: '标签 tag', value: v.gamekeeTag, placeholder: '2', help: '2 = 默认；9 = 安装教程' })}
              ${field({ key: 'editorType', label: '编辑器格式', type: 'select', value: v.editorType, options: [['1', '富文本 JSON（editor_type=1）'], ['0', 'HTML（editor_type=0）']] })}
              ${field({ key: 'maxTitleLength', label: '标题最大长度', type: 'number', value: v.maxTitleLength, min: 10, max: 200 })}
              ${field({ key: 'includeAttribution', label: '追加转载声明与原文链接', type: 'checkbox', value: v.includeAttribution })}
            </div>
            <div class="toolbar" style="margin-top:14px">
              <button class="btn" type="button" data-action="test-target" data-target="gamekee">检查 GameKee 登录</button>
              ${v.gamekeeCookieTextSet ? '<button class="btn ghost" type="button" data-action="clear-gamekee-cookie">清除已保存 Cookies</button>' : ''}
            </div>
          </div>
        </div>

        <div class="card settings-section" id="settings-schedule">
          <header><h2>发布调度</h2><span class="sub">时间窗口 / 间隔 / 日限</span></header>
          <div class="body">
            <div class="grid">
              ${field({ key: 'autoPublish', label: '自动发布（审核通过后自动入队）', type: 'checkbox', value: v.autoPublish })}
              ${field({ key: 'paused', label: '暂停队列', type: 'checkbox', value: v.paused })}
              ${field({ key: 'publishIntervalSeconds', label: '最小间隔（秒）', type: 'number', value: v.publishIntervalSeconds, min: 10, max: 86400 })}
              ${field({ key: 'dailyLimit', label: '每日上限', type: 'number', value: v.dailyLimit, min: 1, max: 10000 })}
              ${field({ key: 'publishWindowStart', label: '窗口开始 HH:mm', value: v.publishWindowStart })}
              ${field({ key: 'publishWindowEnd', label: '窗口结束 HH:mm', value: v.publishWindowEnd })}
              ${field({ key: 'timeZone', label: '时区', value: v.timeZone, help: '例如 Asia/Shanghai' })}
            </div>
          </div>
        </div>

        <div class="card settings-section" id="settings-review">
          <header><h2>自动审核</h2><span class="sub">关键字规则 + AI 提示词</span></header>
          <div class="body">
            <div class="grid">
              ${field({ key: 'autoReview', label: '新草稿自动审核', type: 'checkbox', value: v.autoReview })}
              ${field({ key: 'aiEnabled', label: '启用 AI 审核（关键字未命中时）', type: 'checkbox', value: v.aiEnabled })}
              ${field({ key: 'aiOnError', label: 'AI 失败回落策略', type: 'select', value: v.aiOnError, options: [['review', '转人工'], ['approve', '自动通过'], ['reject', '自动拒绝']] })}
            </div>
            <div class="grid" style="margin-top:14px">
              ${field({ key: 'keywordAllow', label: '自动通过关键词（换行/逗号分隔）', type: 'textarea', value: v.keywordAllow, help: '命中任一词直接通过' })}
              ${field({ key: 'keywordBlock', label: '自动拒绝关键词', type: 'textarea', value: v.keywordBlock, help: '优先级最高，命中直接拒绝' })}
              ${field({ key: 'keywordFlag', label: '强制人工关键词', type: 'textarea', value: v.keywordFlag, help: '命中后强制转人工审核' })}
            </div>
            <div class="grid" style="margin-top:14px">
              ${field({ key: 'aiBaseUrl', label: 'AI Base URL', value: v.aiBaseUrl, placeholder: 'https://api.openai.com/v1' })}
              ${field({ key: 'aiModel', label: '模型', value: v.aiModel, placeholder: 'gpt-4o-mini' })}
              ${field({ key: 'aiApiKey', label: 'API Key', secret: true, value: '', placeholder: maskedKey, help: '留空表示不修改已保存的 Key' })}
              ${field({ key: 'aiMinConfidence', label: '最低置信度', type: 'number', value: v.aiMinConfidence, min: 0, max: 1, step: 0.05, help: '低于此值的通过结论降级为人工' })}
            </div>
            <div class="field" style="margin-top:14px">
              <label for="set-aiPrompt">审核提示词</label>
              <textarea id="set-aiPrompt" data-setting="aiPrompt" rows="12">${esc(v.aiPrompt)}</textarea>
              <span class="help">支持占位符 {{title}} {{author}} {{sourceUrl}} {{content}}；要求模型只输出 JSON 结论。</span>
            </div>
            <div class="toolbar" style="margin-top:14px">
              <button class="btn" type="button" data-action="test-target" data-target="ai">测试 AI 审核</button>
            </div>
          </div>
        </div>

        <div class="card settings-section" id="settings-announcements">
          <header>
            <h2>公告与代理</h2>
            <button class="btn sm" type="button" data-action="test-target" data-target="proxy">测试代理</button>
          </header>
          <div class="body">
            <div class="grid">
              ${field({ key: 'announcementAutoSync', label: '定时抓取公告', type: 'checkbox', value: v.announcementAutoSync })}
              ${field({ key: 'announcementTranslate', label: 'AI 翻译（日服/国际服必需）', type: 'checkbox', value: v.announcementTranslate })}
              ${field({ key: 'announcementAutoApprove', label: '官方公告自动通过', type: 'checkbox', value: v.announcementAutoApprove })}
              ${field({ key: 'announcementProxy', label: '公告代理', value: v.announcementProxy, help: 'HTTP(S) 代理；国际服必填' })}
              ${field({ key: 'announcementSyncIntervalSeconds', label: '同步间隔（秒）', type: 'number', value: v.announcementSyncIntervalSeconds, min: 60, max: 86400 })}
              ${field({ key: 'announcementMaxItemsPerRun', label: '每源单轮上限', type: 'number', value: v.announcementMaxItemsPerRun, min: 1, max: 50 })}
            </div>
            <div class="field" style="margin-top:14px">
              <label for="set-announcementTranslatePrompt">翻译提示词</label>
              <textarea id="set-announcementTranslatePrompt" data-setting="announcementTranslatePrompt" rows="8">${esc(v.announcementTranslatePrompt)}</textarea>
              <span class="help">支持占位符 {{source}} {{title}} {{markdown}}</span>
            </div>
          </div>
        </div>

        <div class="settings-save-bar" id="settings-save-bar">
          <span class="save-state" id="settings-save-state"><span class="save-dot" aria-hidden="true"></span>保存后立即生效，无需重启</span>
          <div class="toolbar">
            <button class="btn ghost sm" type="button" data-action="settings-reload">重新读取</button>
            <button class="btn primary" type="submit" data-keep-enabled>保存设置</button>
          </div>
        </div>
      </form>
    </div>
  `;
  updateSettingsDirtyUi();
}

// ------------------------------------------------------------------ editor modal

function openModal({ kicker = 'WORKSPACE', title = '详情', statusHtml = '', headToolsHtml = '', bodyHtml = '', footHtml = '' }) {
  const kickerEl = $('#modal-kicker');
  const statusEl = $('#modal-status');
  const toolsEl = $('#modal-head-tools');
  const dirtyEl = $('#modal-dirty');
  if (kickerEl) kickerEl.textContent = kicker;
  if (statusEl) statusEl.innerHTML = statusHtml;
  if (toolsEl) toolsEl.innerHTML = headToolsHtml;
  if (dirtyEl) dirtyEl.hidden = !state.editorDirty;
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = bodyHtml;
  $('#modal-foot').innerHTML = footHtml;
  $('#modal').classList.remove('hidden');
}

function closeModal(force = false) {
  if (!force && state.editorDirty && !$('#modal').classList.contains('hidden')) {
    if (!window.confirm('当前稿件有未保存的修改，确定关闭？')) return;
  }
  $('#modal').classList.add('hidden');
  state.editing = null;
  state.editorDirty = false;
  const dirtyEl = $('#modal-dirty');
  if (dirtyEl) dirtyEl.hidden = true;
}

function updateEditorDirty() {
  const editing = state.editing;
  if (!editing) return;
  const titleEl = $('#draft-title');
  const mdEl = $('#draft-markdown');
  const dirty = (titleEl && titleEl.value !== String(editing.draft.title ?? ''))
    || (mdEl && mdEl.value !== String(editing.draft.markdown ?? ''));
  state.editorDirty = Boolean(dirty);
  const dirtyEl = $('#modal-dirty');
  if (dirtyEl) dirtyEl.hidden = !state.editorDirty;
  const statsEl = $('#editor-stats');
  if (statsEl && mdEl) {
    statsEl.textContent = `${countChars(mdEl.value)} 字 · ${countMarkdownImages(mdEl.value)} 图`;
  }
}

function applyEditorMode() {
  const wb = $('#editor-workbench');
  if (!wb) return;
  wb.classList.remove('mode-split', 'mode-write', 'mode-preview');
  wb.classList.add(`mode-${state.editorMode}`);
  for (const btn of document.querySelectorAll('[data-editor-mode]')) {
    btn.classList.toggle('active', btn.dataset.editorMode === state.editorMode);
  }
}

function applyPreviewDevice() {
  const frame = $('#preview-frame');
  if (!frame) return;
  frame.classList.toggle('mobile', state.previewDevice === 'mobile');
  for (const btn of document.querySelectorAll('[data-preview-device]')) {
    btn.classList.toggle('active', btn.dataset.previewDevice === state.previewDevice);
  }
}

function previewDoc(html) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
    *{box-sizing:border-box}
    html{background:#ebe6db}
    body{max-width:820px;min-height:100vh;margin:0 auto;padding:44px 52px;background:#fffdf9;color:#23201b;font:15.5px/1.85 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;box-shadow:0 0 28px rgba(25,24,21,.06);overflow-wrap:break-word}
    img{max-width:100%;height:auto;border:1px solid #ddd6c8;border-radius:4px;margin:.6em 0}
    h1,h2,h3,h4,h5{color:#171512;line-height:1.35;letter-spacing:-.02em;margin:1.5em 0 .6em}
    h1{margin-top:0;font-size:1.95em;padding-bottom:.3em;border-bottom:1.5px solid #23201c}
    h2{font-size:1.42em;padding-bottom:.28em;border-bottom:1px solid #dfd8ca}
    h3{font-size:1.16em}
    p{margin:.85em 0}ul,ol{padding-left:1.5em}li+li{margin-top:.28em}
    blockquote{border-left:3px solid #b5402b;margin:1.25em 0;padding:.45em 0 .45em 16px;background:#f7f3ea;color:#554e43}
    a{color:#9c3320;text-underline-offset:3px}
    code{padding:.14em .38em;border-radius:3px;background:#f1ece2;color:#782d1f;font:.88em ui-monospace,SFMono-Regular,Consolas,monospace}
    pre{background:#f5f1e8;border:1px solid #dfd8ca;border-radius:4px;padding:14px 16px;overflow:auto;line-height:1.6}
    pre code{padding:0;background:none;color:inherit}
    hr{border:0;border-top:1px solid #dfd8ca;margin:2em 0}
    table{width:100%;border-collapse:collapse;margin:1em 0}th,td{padding:8px 10px;border:1px solid #dfd8ca;text-align:left}th{background:#f5f1e8}
    .muted{color:#867f72}
    @media(max-width:480px){body{padding:24px 18px;font-size:14.5px}h1{font-size:1.6em}}
  </style></head><body>${html || '<p class="muted">（空正文）</p>'}</body></html>`;
}

async function openEditor(id) {
  const detail = await api(`/api/drafts/${id}`);
  state.editing = detail;
  state.editorDirty = false;
  if (window.innerWidth <= 640 && state.editorMode === 'split') {
    state.editorMode = 'write';
  }
  const draft = detail.draft;
  const publication = detail.publication;
  const sourceUrl = safeHref(draft.sourceUrl);
  const pubUrl = safeHref(publication?.url);

  openModal({
    kicker: `MANUSCRIPT · #${draft.id}`,
    title: draft.title || `草稿 #${draft.id}`,
    statusHtml: statusBadge(draft.status),
    headToolsHtml: `<div class="segmented" role="group" aria-label="编辑器视图">
      <button type="button" data-editor-mode="split">分栏</button>
      <button type="button" data-editor-mode="write">编辑</button>
      <button type="button" data-editor-mode="preview">预览</button>
    </div>`,
    bodyHtml: `
      <div class="editor-workbench mode-${state.editorMode}" id="editor-workbench">
        <div class="editor-pane-write">
          <input id="draft-title" class="editor-title-input" type="text" value="${esc(draft.title)}" maxlength="200" placeholder="输入文章标题…" aria-label="文章标题">
          ${renderMdToolbar('draft-markdown')}
          <textarea id="draft-markdown" class="editor-markdown-input" aria-label="Markdown 正文">${esc(draft.markdown)}</textarea>
          <div class="editor-meta-strip">
            <span id="editor-stats">${countChars(draft.markdown)} 字 · ${countMarkdownImages(draft.markdown)} 图</span>
            <span>
              ${sourceUrl ? `<a href="${sourceUrl}" target="_blank" rel="noopener">查看来源 ↗</a>` : '手工草稿'}
              ${draft.review?.reason ? ` · 审核：${esc(draft.review.reason)}` : ''}
              ${publication && pubUrl ? ` · 已发布 <a href="${pubUrl}" target="_blank" rel="noopener">#${esc(publication.content_id)}</a>` : ''}
            </span>
          </div>
          <div class="meta" style="margin-top:6px">修改正文后将重置为「草稿」并需重新审核；按 Ctrl/Cmd + S 快速保存。</div>
        </div>
        <div class="editor-pane-preview">
          <div class="preview-bar">
            <span>基于已保存内容的排版预览 · 发布时图片将转存 GameKee CDN</span>
            <div class="segmented" role="group" aria-label="预览宽度">
              <button type="button" data-preview-device="desktop">桌面</button>
              <button type="button" data-preview-device="mobile">手机</button>
            </div>
          </div>
          <div class="preview-stage">
            <iframe id="preview-frame" class="preview-frame" sandbox="allow-same-origin" title="文章排版预览"></iframe>
          </div>
        </div>
      </div>
    `,
    footHtml: `
      <button class="btn primary" type="button" data-action="editor-save">保存</button>
      <button class="btn" type="button" data-action="editor-review">保存并审核</button>
      <button class="btn ok" type="button" data-action="editor-approve">通过</button>
      <button class="btn danger" type="button" data-action="editor-reject">拒绝</button>
      <button class="btn" type="button" data-action="editor-queue">入队</button>
      <span class="spacer"></span>
      ${publication ? '<button class="btn" type="button" data-action="editor-update">更新已发布文章</button>' : ''}
      <button class="btn accent" type="button" data-action="editor-publish">立即发布</button>
      <button class="btn ghost" type="button" data-action="modal-close">关闭</button>
    `,
  });

  const frame = $('#preview-frame');
  if (frame) frame.srcdoc = previewDoc(detail.preview?.html ?? '');
  applyEditorMode();
  applyPreviewDevice();
}

async function saveEditor() {
  const editing = state.editing;
  if (!editing) return null;
  const title = $('#draft-title').value.trim();
  const markdown = $('#draft-markdown').value;
  const result = await api(`/api/drafts/${editing.draft.id}`, { method: 'PATCH', body: { title, markdown } });
  state.editorDirty = false;
  toast('已保存', 'ok');
  return result.draft;
}

async function refreshEditor() {
  const editing = state.editing;
  if (!editing) return;
  await openEditor(editing.draft.id);
}

async function afterDraftChange() {
  await Promise.all([loadState(), loadDrafts(), loadQueue(), loadPublications()]);
  renderStatusChips();
  if (state.route === 'drafts') renderDrafts();
  if (state.route === 'queue') renderQueue();
  if (state.route === 'announcements') await renderAnnouncements();
  if (!$('#modal').classList.contains('hidden')) await refreshEditor();
}

// ------------------------------------------------------------------ action handling

async function handleAction(button) {
  const action = button.dataset.action;
  const id = Number(button.dataset.id);
  switch (action) {
    case 'announcement-toggle':
      await api(`/api/announcements/sources/${button.dataset.key}`, { method: 'PATCH', body: { enabled: button.dataset.enabled === 'true' } });
      await renderAnnouncements();
      return;
    case 'announcement-sync-all': {
      setBusy(true);
      toast('正在同步全部公告源，请稍候…');
      try {
        const result = await api('/api/announcements/sync', { method: 'POST', body: {} });
        if (result.skipped) toast('已有公告同步任务在运行', '');
        else toast(`公告同步完成：新草稿 ${result.created.length}，失败 ${result.errors.length}`, result.errors.length ? 'error' : 'ok');
      } finally {
        setBusy(false);
      }
      await renderAnnouncements();
      return;
    }
    case 'announcement-sync': {
      button.disabled = true;
      try {
        const result = await api('/api/announcements/sync', { method: 'POST', body: { source: button.dataset.key } });
        toast(`新增 ${result.created.length} 条，失败 ${result.errors.length} 条`, result.errors.length ? 'error' : 'ok');
        await renderAnnouncements();
      } finally { button.disabled = false; }
      return;
    }
    case 'toggle-theme': {
      const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = theme;
      try {
        localStorage.setItem('gc-theme', theme);
      } catch (error) { /* 隐私模式下仅切换当前页面 */ }
      syncThemeUi();
      return;
    }
    case 'refresh':
    case 'log-refresh':
    case 'settings-reload':
      if (action === 'settings-reload' && state.settingsDirty && !window.confirm('放弃未保存的设置修改并重新读取？')) return;
      await loadRoute();
      return;
    case 'sync': {
      setBusy(true);
      toast('正在同步 B 站，请稍候…');
      try {
        const result = await api('/api/sync', { method: 'POST' });
        if (result.skipped) toast('已有同步任务在运行', '');
        else toast(`同步完成：新建 ${result.created.length} 篇，失败 ${result.errors.length} 篇`, result.errors.length ? 'error' : 'ok');
        await loadRoute();
      } finally {
        setBusy(false);
      }
      return;
    }
    case 'pause':
      await api('/api/queue/pause', { method: 'POST' });
      toast('队列已暂停', 'ok');
      await loadRoute();
      return;
    case 'resume':
      await api('/api/queue/resume', { method: 'POST' });
      toast('队列已恢复', 'ok');
      await loadRoute();
      return;
    case 'queue-publish': {
      setBusy(true);
      try {
        const result = await api(`/api/queue/${id}/publish`, { method: 'POST', body: { force: true } });
        toast('发布成功', 'ok', result.result?.url);
      } finally {
        setBusy(false);
      }
      await loadRoute();
      return;
    }
    case 'queue-retry':
      await api(`/api/queue/${id}/retry`, { method: 'POST' });
      toast('已重置为待发布', 'ok');
      await loadRoute();
      return;
    case 'queue-cancel':
      await api(`/api/queue/${id}/cancel`, { method: 'POST' });
      toast('已取消', 'ok');
      await loadRoute();
      return;
    case 'publication-update': {
      const contentId = button.dataset.contentId || '';
      if (!window.confirm(`将用本地草稿全量覆盖 GameKee #${contentId}。在原站或“帖子编辑器”中直接做的修改不会同步到草稿，可能被覆盖。确认继续？`)) return;
      setBusy(true);
      try {
        await api(`/api/publications/${id}/update`, { method: 'POST', body: {} });
        toast('已更新到 GameKee', 'ok');
      } finally {
        setBusy(false);
      }
      await afterDraftChange();
      return;
    }
    case 'draft-edit':
      await openEditor(id);
      return;
    case 'draft-clear-filter':
      state.draftStatus = '';
      state.draftQuery = '';
      await loadDrafts();
      renderDrafts();
      return;
    case 'draft-review': {
      setBusy(true);
      try {
        const result = await api(`/api/drafts/${id}/review`, { method: 'POST' });
        toast(`审核结果：${result.draft.status}`, result.draft.status === 'REJECTED' ? 'error' : 'ok');
        await afterDraftChange();
      } finally {
        setBusy(false);
      }
      return;
    }
    case 'draft-approve':
      await api(`/api/drafts/${id}/approve`, { method: 'POST', body: { reason: '列表人工通过' } });
      toast('已通过', 'ok');
      await afterDraftChange();
      return;
    case 'draft-reject': {
      const reason = window.prompt('拒绝理由', '人工拒绝');
      if (reason === null) return;
      await api(`/api/drafts/${id}/reject`, { method: 'POST', body: { reason } });
      toast('已拒绝', 'ok');
      await afterDraftChange();
      return;
    }
    case 'draft-queue':
      await api(`/api/drafts/${id}/queue`, { method: 'POST' });
      toast('已入队（发布受窗口/日限/间隔约束）', 'ok');
      await afterDraftChange();
      return;
    case 'draft-publish': {
      if (!window.confirm('立即发布会忽略窗口、日限与间隔限制，确认？')) return;
      setBusy(true);
      try {
        const result = await api(`/api/drafts/${id}/publish`, { method: 'POST', body: { force: true } });
        toast(`发布成功${result.result?.contentId ? `：#${result.result.contentId}` : ''}`, 'ok', result.result?.url);
      } finally {
        setBusy(false);
      }
      await afterDraftChange();
      return;
    }
    case 'draft-update': {
      const detail = await api(`/api/drafts/${id}`);
      if (!detail.publication) {
        toast('没有找到发布记录', 'error');
        return;
      }
      if (!window.confirm(`将把当前内容覆盖更新到 GameKee #${detail.publication.content_id}，确认？`)) return;
      setBusy(true);
      try {
        await api(`/api/publications/${detail.publication.id}/update`, { method: 'POST', body: {} });
        toast('已更新到 GameKee', 'ok');
      } finally {
        setBusy(false);
      }
      await afterDraftChange();
      return;
    }
    case 'editor-save':
      setBusy(true);
      try {
        await saveEditor();
        await afterDraftChange();
      } finally {
        setBusy(false);
      }
      return;
    case 'editor-review': {
      setBusy(true);
      try {
        const draft = await saveEditor();
        const result = await api(`/api/drafts/${draft.id}/review`, { method: 'POST' });
        toast(`审核结果：${result.draft.status}`, result.draft.status === 'REJECTED' ? 'error' : 'ok');
        await afterDraftChange();
      } finally {
        setBusy(false);
      }
      return;
    }
    case 'editor-approve':
      await saveEditor();
      await api(`/api/drafts/${state.editing.draft.id}/approve`, { method: 'POST', body: { reason: '编辑器人工通过' } });
      toast('已通过', 'ok');
      await afterDraftChange();
      return;
    case 'editor-reject': {
      const reason = window.prompt('拒绝理由', '人工拒绝');
      if (reason === null) return;
      await saveEditor();
      await api(`/api/drafts/${state.editing.draft.id}/reject`, { method: 'POST', body: { reason } });
      toast('已拒绝', 'ok');
      await afterDraftChange();
      return;
    }
    case 'editor-queue':
      await saveEditor();
      await api(`/api/drafts/${state.editing.draft.id}/queue`, { method: 'POST' });
      toast('已入队', 'ok');
      await afterDraftChange();
      return;
    case 'editor-publish': {
      if (!window.confirm('立即发布会忽略窗口/日限/间隔，确认？')) return;
      setBusy(true);
      try {
        await saveEditor();
        const result = await api(`/api/drafts/${state.editing.draft.id}/publish`, { method: 'POST', body: { force: true } });
        toast(`发布成功${result.result?.contentId ? `：#${result.result.contentId}` : ''}`, 'ok', result.result?.url);
        closeModal(true);
        await afterDraftChange();
      } finally {
        setBusy(false);
      }
      return;
    }
    case 'editor-update': {
      const publication = state.editing?.publication;
      if (!publication) return;
      if (!window.confirm(`将当前内容覆盖更新到 GameKee #${publication.content_id}，确认？`)) return;
      setBusy(true);
      try {
        await saveEditor();
        await api(`/api/publications/${publication.id}/update`, { method: 'POST', body: {} });
        toast('已更新到 GameKee', 'ok');
        await afterDraftChange();
      } finally {
        setBusy(false);
      }
      return;
    }
    case 'modal-close':
      closeModal();
      return;
    case 'clear-gamekee-cookie': {
      if (!window.confirm('清除已保存的 GameKee Cookies？清除后将改用 Cookie 文件（如有）。')) return;
      await api('/api/settings', { method: 'PATCH', body: { values: { gamekeeCookieText: '' } } });
      toast('已清除', 'ok');
      await loadRoute();
      return;
    }
    case 'subscription-add': {
      const mid = String($('#sub-mid')?.value ?? '').trim();
      const name = String($('#sub-name')?.value ?? '').trim();
      const mode = $('#sub-mode')?.value === 'article' ? 'article' : 'dynamic';
      const includeForwards = Boolean($('#sub-forwards')?.checked);
      if (!/^\d{1,20}$/.test(mid)) {
        toast('B 站 UID 必须是数字', 'error');
        return;
      }
      setBusy(true);
      try {
        await api('/api/subscriptions', { method: 'POST', body: { mid, name, mode, includeForwards } });
        toast('订阅已添加，从此刻开始抓取新内容', 'ok');
      } finally {
        setBusy(false);
      }
      await loadRoute();
      return;
    }
    case 'subscription-sync': {
      setBusy(true);
      toast('正在同步该订阅，请稍候…');
      try {
        const result = await api(`/api/subscriptions/${id}/sync`, { method: 'POST' });
        if (result.skipped) toast('已有同步任务在运行', '');
        else toast(`同步完成：新草稿 ${result.created.length}，失败 ${result.errors.length}`, result.errors.length ? 'error' : 'ok');
      } finally {
        setBusy(false);
      }
      await loadRoute();
      return;
    }
    case 'subscription-toggle': {
      const enabled = button.dataset.enabled === '1';
      await api(`/api/subscriptions/${id}`, { method: 'PATCH', body: { enabled } });
      toast(enabled ? '订阅已启用' : '订阅已暂停', 'ok');
      await loadRoute();
      return;
    }
    case 'subscription-delete': {
      if (!window.confirm('删除该订阅？已生成的草稿会保留；之后不再抓取该账号。')) return;
      await api(`/api/subscriptions/${id}`, { method: 'DELETE' });
      toast('订阅已删除', 'ok');
      await loadRoute();
      return;
    }
    case 'test-target': {
      const target = button.dataset.target;
      button.disabled = true;
      try {
        const result = await api('/api/settings/test', { method: 'POST', body: { target } });
        toast(result.message, result.ok ? 'ok' : 'error');
      } finally {
        button.disabled = false;
      }
      return;
    }
    case 'log-clear-filter':
      state.logLevel = '';
      state.logScope = '';
      state.logQuery = '';
      await loadLogs();
      renderLogs();
      return;
    default:
      return;
  }
}

// ------------------------------------------------------------------ event wiring

document.addEventListener('click', event => {
  const mdBtn = event.target.closest('[data-md-kind]');
  if (mdBtn) {
    event.preventDefault();
    const target = document.getElementById(mdBtn.dataset.mdTarget);
    insertMarkdownSnippet(target, mdBtn.dataset.mdKind);
    return;
  }

  const editorModeBtn = event.target.closest('[data-editor-mode]');
  if (editorModeBtn) {
    event.preventDefault();
    state.editorMode = editorModeBtn.dataset.editorMode;
    applyEditorMode();
    return;
  }

  const previewDeviceBtn = event.target.closest('[data-preview-device]');
  if (previewDeviceBtn) {
    event.preventDefault();
    state.previewDevice = previewDeviceBtn.dataset.previewDevice;
    applyPreviewDevice();
    return;
  }

  const queueTab = event.target.closest('[data-queue-filter]');
  if (queueTab) {
    event.preventDefault();
    state.queueFilter = queueTab.dataset.queueFilter;
    renderQueue();
    return;
  }

  const draftTab = event.target.closest('[data-draft-status]');
  if (draftTab) {
    event.preventDefault();
    state.draftStatus = draftTab.dataset.draftStatus;
    loadDrafts().then(() => renderDrafts()).catch(error => toast(error.message, 'error'));
    return;
  }

  const logTab = event.target.closest('[data-log-level]');
  if (logTab) {
    event.preventDefault();
    state.logLevel = logTab.dataset.logLevel;
    loadLogs().then(() => renderLogs()).catch(error => toast(error.message, 'error'));
    return;
  }

  const settingsNavBtn = event.target.closest('[data-settings-nav]');
  if (settingsNavBtn) {
    event.preventDefault();
    const key = settingsNavBtn.dataset.settingsNav;
    state.activeSettingsSection = key;
    for (const el of document.querySelectorAll('[data-settings-nav]')) {
      el.classList.toggle('active', el.dataset.settingsNav === key);
    }
    const section = document.getElementById(`settings-${key}`);
    if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }

  const button = event.target.closest('[data-action]');
  if (!button) return;
  event.preventDefault();
  handleAction(button).catch(error => {
    toast(error.message || String(error), 'error');
    setBusy(false);
  });
});

document.addEventListener('input', event => {
  const target = event.target;
  if (target.id === 'draft-search') {
    state.draftQuery = target.value;
    const wrap = $('#drafts-table-wrap');
    if (wrap) wrap.innerHTML = buildDraftsTableHtml();
    return;
  }
  if (target.id === 'draft-title' || target.id === 'draft-markdown') {
    updateEditorDirty();
    return;
  }
  if (target.id === 'manual-markdown') {
    const stats = $('#manual-stats');
    if (stats) stats.textContent = `${countChars(target.value)} 字 · ${countMarkdownImages(target.value)} 图`;
    return;
  }
  if (target.matches && target.matches('[data-setting]')) {
    state.settingsDirty = true;
    updateSettingsDirtyUi();
  }
});

document.addEventListener('change', event => {
  const target = event.target;
  if (target.id === 'log-scope') {
    state.logScope = target.value;
    loadLogs().then(() => renderLogs()).catch(error => toast(error.message, 'error'));
    return;
  }
  if (target.matches && target.matches('[data-setting]')) {
    state.settingsDirty = true;
    updateSettingsDirtyUi();
  }
});

document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    if (!$('#modal').classList.contains('hidden') && state.editing) {
      event.preventDefault();
      setBusy(true);
      saveEditor()
        .then(() => afterDraftChange())
        .catch(error => toast(error.message, 'error'))
        .finally(() => setBusy(false));
      return;
    }
  }
  if (event.key === 'Enter' && ['sub-mid', 'sub-name'].includes(event.target.id)) {
    event.preventDefault();
    const add = document.querySelector('[data-action="subscription-add"]');
    if (add) add.click();
    return;
  }
  if (event.key === 'Enter' && event.target.id === 'log-query') {
    state.logQuery = event.target.value;
    loadLogs().then(() => renderLogs()).catch(error => toast(error.message, 'error'));
    return;
  }
  if (event.key === 'Escape' && !$('#modal').classList.contains('hidden')) {
    closeModal();
  }
});

$('#modal').addEventListener('click', event => {
  if (event.target.id === 'modal') closeModal();
});

document.addEventListener('submit', event => {
  if (event.target.id === 'manual-form') {
    event.preventDefault();
    submitManual(event.target).catch(error => {
      const box = $('#manual-result');
      if (box) box.innerHTML = `<div class="notice danger manual-result">${esc(error.message)}</div>`;
      else toast(error.message, 'error');
    });
  }
  if (event.target.id === 'settings-form') {
    event.preventDefault();
    saveSettings().catch(error => toast(error.message, 'error'));
  }
});

document.addEventListener('reset', event => {
  if (event.target.id === 'manual-form') {
    setTimeout(() => {
      const stats = $('#manual-stats');
      if (stats) stats.textContent = '0 字 · 0 图';
    }, 0);
  }
});

async function submitManual(form) {
  const formData = new FormData(form);
  const payload = {
    url: String(formData.get('url') || '').trim(),
    kind: String(formData.get('kind') || 'auto'),
    title: String(formData.get('title') || '').trim(),
    author: String(formData.get('author') || '').trim(),
    markdown: String(formData.get('markdown') || ''),
  };
  if (!payload.url && !payload.markdown.trim()) {
    throw new Error('请填写 B 站链接，或撰写 Markdown 正文');
  }
  const submit = form.querySelector('button[type=submit]');
  submit.disabled = true;
  try {
    const result = await api('/api/manual', { method: 'POST', body: payload });
    const draft = result.draft;
    $('#manual-result').innerHTML = `<div class="notice ok stack manual-result">
      <div>已创建草稿 #${draft.id}：<strong>${esc(draft.title)}</strong> · ${statusBadge(draft.status)}${result.existing ? '（已存在，直接复用）' : ''}</div>
      ${draft.review?.reason ? `<div class="muted">审核：${esc(draft.review.reason)}</div>` : ''}
      <div class="actions" style="margin-top:4px">
        <button class="btn sm primary" type="button" data-action="draft-edit" data-id="${draft.id}">立即编辑/预览</button>
        <a class="btn sm" href="#/drafts">去草稿列表</a>
      </div>
    </div>`;
    toast('草稿已创建', 'ok');
    form.reset();
    const stats = $('#manual-stats');
    if (stats) stats.textContent = '0 字 · 0 图';
    await loadState().catch(() => {});
    renderStatusChips();
  } finally {
    submit.disabled = false;
  }
}

async function saveSettings() {
  const payload = {};
  for (const input of document.querySelectorAll('[data-setting]')) {
    const key = input.dataset.setting;
    if (input.type === 'checkbox') payload[key] = input.checked;
    else if (input.type === 'number') payload[key] = Number(input.value);
    else if (input.dataset.secret === '1') {
      if (input.value.trim()) payload[key] = input.value.trim();
    } else payload[key] = input.value;
  }
  const result = await api('/api/settings', { method: 'PATCH', body: { values: payload } });
  state.settings = result.values;
  state.settingsDirty = false;
  toast('设置已保存并即时生效', 'ok');
  await loadState();
  renderStatusChips();
  renderSettings();
}

// ------------------------------------------------------------------ boot

window.addEventListener('beforeunload', e => {
  if (remoteEditor?.dirty()) { e.preventDefault(); e.returnValue = ''; }
});
window.addEventListener('hashchange', event => {
  if (remoteEditor?.dirty() && !confirm('有未保存的修改或正在进行的请求，确定离开编辑器？')) {
    history.replaceState(null, '', event.oldURL);
    return;
  }
  if (remoteEditor) $('#view').replaceChildren();
  remoteEditor = null;
  closeModal(true);
  loadRoute().catch(error => toast(error.message, 'error'));
});

setInterval(() => {
  if (document.hidden) return;
  if (!['queue', 'drafts', 'announcements'].includes(state.route)) return;
  if (!$('#modal').classList.contains('hidden')) return;
  const active = document.activeElement;
  if (active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) return;
  loadRoute(true).catch(() => {});
}, 5000);

if (!location.hash) location.hash = '#/queue';
syncThemeUi();
loadRoute().catch(error => toast(error.message, 'error'));
