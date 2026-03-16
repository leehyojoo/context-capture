'use strict';
/**
 * content/action-tracker.js
 * 역할: 사용자 액션(클릭·폼 제출) 이벤트 캡처 + FIFO 로그 저장소
 *
 * 실행 컨텍스트: world "MAIN"
 *   → document 이벤트에 직접 접근 가능
 *   → chrome.runtime API 사용 불가 → window.message 브릿지로 응답
 *
 * 주의:
 *   - window 전역 노출 금지 (_actionStore를 window에 노출하지 않는다)
 *   - 폼 필드값(value) 수집 금지 — form.action URL만 기록
 */

const MAX_ACTION_LOGS = 10;
const LABEL_MAX_LEN = 20;

// ── 독립 스토어 ────────────────────────────────────────────────────
const _actionStore = { actionLogs: [] };

function _addActionLog(entry) {
  _actionStore.actionLogs.push(entry);
  if (_actionStore.actionLogs.length > MAX_ACTION_LOGS) {
    _actionStore.actionLogs.shift();
  }
}

// ── 클릭 캡처 (capture phase) ─────────────────────────────────────
document.addEventListener('click', (e) => {
  const el = e.target.closest('button, a, [role="button"]') || e.target;
  _addActionLog({
    type: 'click',
    tag: el.tagName.toLowerCase(),
    id: el.id || '',
    label: (el.textContent || '').trim().slice(0, LABEL_MAX_LEN),
    timestamp: new Date().toISOString(),
  });
}, true);

// ── 폼 제출 캡처 (capture phase) ──────────────────────────────────
document.addEventListener('submit', (e) => {
  const form = e.target;
  _addActionLog({
    type: 'submit',
    tag: 'form',
    id: form.id || '',
    label: form.action || '',
    timestamp: new Date().toISOString(),
  });
}, true);

// ── CC_GET_ACTIONS — bridge.js(ISOLATED)의 window.postMessage 요청 처리 ──
window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  if (!event.data || event.data.type !== 'CC_GET_ACTIONS') return;

  const { nonce } = event.data;
  window.postMessage({
    type: 'CC_ACTIONS_RESPONSE',
    nonce,
    payload: {
      actionLogs: [..._actionStore.actionLogs],
    },
  }, '*');
});

// ── 테스트 전용 export ────────────────────────────────────────────
if (typeof module !== 'undefined') {
  module.exports = { _actionStore };
}
