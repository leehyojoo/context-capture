'use strict';

// ── DOM 참조 ──────────────────────────────────────────────────────
const editorEl      = document.getElementById('markdown-editor');
const emptyStateEl  = document.getElementById('empty-state');
const copyBtn       = document.getElementById('copy-btn');
const copyScreenBtn = document.getElementById('copy-screenshot-btn');
const statusMsg     = document.getElementById('status-msg');
const debugLogList  = document.getElementById('debug-log-list');
const debugPanel    = document.getElementById('debug-panel');
const badgeArea     = document.getElementById('badge-area');
const networkTbody  = document.getElementById('network-tbody');
const networkTable  = document.getElementById('network-table');
const networkEmpty  = document.getElementById('network-empty');
const consoleList   = document.getElementById('console-list');
const consoleEmpty  = document.getElementById('console-empty');
const actionList    = document.getElementById('action-list');
const actionEmpty   = document.getElementById('action-empty');
const rawToggle     = document.getElementById('raw-toggle');

let _screenshotDataUrl = '';
let _statusTimer = null;

// ── 헬퍼 ─────────────────────────────────────────────────────────
function showStatus(text, type) {
  statusMsg.textContent = text;
  statusMsg.className = `status status--${type}`;
  clearTimeout(_statusTimer);
  _statusTimer = setTimeout(() => {
    statusMsg.textContent = '';
    statusMsg.className = 'status';
  }, 2500);
}

function toTimeStr(isoStr) {
  try { return new Date(isoStr).toLocaleTimeString('ko-KR', { hour12: false }); }
  catch (_) { return isoStr || ''; }
}

function extractPath(url) {
  try { return new URL(url, location.href).pathname; }
  catch (_) { return url || ''; }
}

// ── 탭 전환 ───────────────────────────────────────────────────────
document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('tab--active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
    tab.classList.add('tab--active');
    document.getElementById(`tab-${tab.dataset.tab}`).classList.remove('hidden');
  });
});

// ── 배지 렌더링 ───────────────────────────────────────────────────
function renderBadges(networkLogs, consoleLogs, actionLogs) {
  while (badgeArea.firstChild) badgeArea.removeChild(badgeArea.firstChild);

  const hasNetError = (networkLogs || []).some((e) => e.status >= 400);
  const hasConError = (consoleLogs || []).some((e) => e.level === 'error');

  [
    [`네트워크 ${(networkLogs || []).length}`, hasNetError],
    [`콘솔 ${(consoleLogs || []).length}`,     hasConError],
    [`액션 ${(actionLogs  || []).length}`,     false],
  ].forEach(([label, isError]) => {
    const span = document.createElement('span');
    span.className = `badge${isError ? ' badge--error' : ''}`;
    span.textContent = label;
    badgeArea.appendChild(span);
  });
}

// ── 네트워크 탭 렌더링 ────────────────────────────────────────────
function renderNetwork(logs, rawLogs) {
  if (!logs || logs.length === 0) return;
  networkEmpty.classList.add('hidden');
  networkTable.classList.remove('hidden');

  logs.forEach((e) => {
    const statusClass = e.status >= 500 ? '5xx' : e.status >= 400 ? '4xx' : '2xx';

    const tr = document.createElement('tr');

    const tdMethod = document.createElement('td');
    tdMethod.textContent = e.method;

    const tdStatus = document.createElement('td');
    const badge = document.createElement('span');
    badge.className = `status-badge status-badge--${statusClass}`;
    badge.textContent = String(e.status);
    tdStatus.appendChild(badge);

    const tdUrl = document.createElement('td');
    tdUrl.textContent = extractPath(e.url);

    const tdDuration = document.createElement('td');
    tdDuration.textContent = `${e.duration ?? '?'}ms`;

    // cURL 복사 버튼
    const tdCurl = document.createElement('td');
    const curlBtn = document.createElement('button');
    curlBtn.className = 'curl-btn';
    curlBtn.textContent = 'cURL';
    curlBtn.addEventListener('click', async (evt) => {
      evt.stopPropagation(); // 아코디언 토글 방지
      const useRaw = rawToggle && rawToggle.checked;
      const target = useRaw
        ? ((rawLogs || []).find((r) => r.id === e.id) || e)
        : e;
      const curlStr = buildCurl(target);
      try {
        await navigator.clipboard.writeText(curlStr);
        showStatus('✅ cURL 복사 완료!', 'success');
      } catch (err) {
        showStatus('❌ cURL 복사 실패: ' + err.message, 'error');
      }
    });
    tdCurl.appendChild(curlBtn);

    tr.appendChild(tdMethod);
    tr.appendChild(tdStatus);
    tr.appendChild(tdUrl);
    tr.appendChild(tdDuration);
    tr.appendChild(tdCurl);

    tr.addEventListener('click', () => {
      const next = tr.nextElementSibling;
      if (next && next.classList.contains('body-row')) {
        next.remove();
      } else {
        const bodyTr = document.createElement('tr');
        bodyTr.className = 'body-row';
        const bodyTd = document.createElement('td');
        bodyTd.colSpan = 5;
        bodyTd.textContent = e.responseBody || '(응답 없음)';
        bodyTr.appendChild(bodyTd);
        tr.after(bodyTr);
      }
    });

    networkTbody.appendChild(tr);
  });
}

// ── 콘솔 탭 렌더링 ────────────────────────────────────────────────
let _consoleLogs = [];

function renderConsoleItems(logs, filterLevel) {
  while (consoleList.firstChild) consoleList.removeChild(consoleList.firstChild);

  const filtered = filterLevel === 'all' ? logs : logs.filter((e) => e.level === filterLevel);

  filtered.forEach((e) => {
    const li = document.createElement('li');
    li.className = 'log-item';

    const timeSpan = document.createElement('span');
    timeSpan.className = 'log-item__time';
    timeSpan.textContent = toTimeStr(e.timestamp);

    const badgeSpan = document.createElement('span');
    badgeSpan.className = `log-item__badge log-item__badge--${e.level}`;
    badgeSpan.textContent = (e.level || '').toUpperCase();

    const msgSpan = document.createElement('span');
    msgSpan.className = 'log-item__msg';
    msgSpan.textContent = e.message || '';

    li.appendChild(timeSpan);
    li.appendChild(badgeSpan);
    li.appendChild(msgSpan);
    consoleList.appendChild(li);
  });
}

function renderConsole(logs) {
  if (!logs || logs.length === 0) return;
  _consoleLogs = logs;
  consoleEmpty.classList.add('hidden');
  consoleList.classList.remove('hidden');

  const filterEl = document.getElementById('console-filter');
  filterEl.classList.remove('hidden');

  renderConsoleItems(logs, 'all');

  filterEl.querySelectorAll('.filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      filterEl.querySelectorAll('.filter-btn').forEach((b) => b.classList.remove('filter-btn--active'));
      btn.classList.add('filter-btn--active');
      renderConsoleItems(_consoleLogs, btn.dataset.level);
    });
  });
}

// ── 액션 탭 렌더링 ────────────────────────────────────────────────
function renderAction(logs) {
  if (!logs || logs.length === 0) return;
  actionEmpty.classList.add('hidden');
  actionList.classList.remove('hidden');

  logs.forEach((e) => {
    const li = document.createElement('li');
    li.className = 'log-item';

    const timeSpan = document.createElement('span');
    timeSpan.className = 'log-item__time';
    timeSpan.textContent = toTimeStr(e.timestamp);

    const icon = e.type === 'submit' ? '📤' : '👆';
    const badgeSpan = document.createElement('span');
    badgeSpan.className = `log-item__badge log-item__badge--${e.type}`;
    badgeSpan.textContent = `${icon} ${e.type}`;

    const msgSpan = document.createElement('span');
    msgSpan.className = 'log-item__msg';
    const tagDisplay = e.className ? `${e.tag || ''}.${e.className}` : (e.tag || '');
    msgSpan.textContent = e.type === 'submit'
      ? `[form] ${e.label || ''}`
      : `[${tagDisplay}] ${e.label || ''}`;

    li.appendChild(timeSpan);
    li.appendChild(badgeSpan);
    li.appendChild(msgSpan);
    actionList.appendChild(li);
  });
}

// ── 디버그 패널 렌더링 ────────────────────────────────────────────
function renderDebugLogs(logs) {
  if (!logs || logs.length === 0) return;
  while (debugLogList.firstChild) debugLogList.removeChild(debugLogList.firstChild);

  const hasError = logs.some((e) => e.level === 'error');
  if (hasError) debugPanel.open = true;

  logs.forEach((entry) => {
    const row = document.createElement('div');
    row.className = `debug-entry debug-entry--${entry.level}`;

    const timeSpan = document.createElement('span');
    timeSpan.className = 'debug-entry__time';
    timeSpan.textContent = toTimeStr(entry.timestamp);

    const stepSpan = document.createElement('span');
    stepSpan.className = 'debug-entry__step';
    stepSpan.textContent = `[${entry.step}]`;

    const msgSpan = document.createElement('span');
    msgSpan.className = 'debug-entry__msg';
    msgSpan.textContent = entry.message;

    row.appendChild(timeSpan);
    row.appendChild(stepSpan);
    row.appendChild(msgSpan);
    debugLogList.appendChild(row);
  });

  debugLogList.scrollTop = debugLogList.scrollHeight;
}

// ── 초기화 ────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  chrome.storage.session.get(['captureData', 'debugLogs', 'rawNetworkLogs'], ({ captureData, debugLogs, rawNetworkLogs }) => {
    renderDebugLogs(debugLogs);

    if (!captureData || !captureData.markdown) {
      emptyStateEl.classList.remove('hidden');
      return;
    }

    const { networkLogs = [], consoleLogs = [], actionLogs = [] } = captureData;

    editorEl.value = captureData.markdown;
    editorEl.classList.remove('hidden');

    if (captureData.screenshot) {
      _screenshotDataUrl = captureData.screenshot;
      copyScreenBtn.disabled = false;
    }

    copyBtn.disabled = false;
    editorEl.focus();

    renderBadges(networkLogs, consoleLogs, actionLogs);
    renderNetwork(networkLogs, rawNetworkLogs || []);
    renderConsole(consoleLogs);
    renderAction(actionLogs);
  });
});

// ── Copy Markdown ─────────────────────────────────────────────────
copyBtn.addEventListener('click', async () => {
  const text = editorEl.value;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    showStatus('✅ 마크다운 복사 완료!', 'success');
  } catch (err) {
    showStatus('❌ 복사 실패: ' + err.message, 'error');
  }
});

// ── Copy Screenshot ───────────────────────────────────────────────
copyScreenBtn.addEventListener('click', async () => {
  if (!_screenshotDataUrl) return;
  try {
    const res = await fetch(_screenshotDataUrl);
    const blob = await res.blob();
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    showStatus('✅ 스크린샷 복사 완료!', 'success');
  } catch (err) {
    showStatus('❌ 스크린샷 복사 실패: ' + err.message, 'error');
  }
});
