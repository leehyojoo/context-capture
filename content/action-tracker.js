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

// ── 연결된 <label> 텍스트 조회 ───────────────────────────────────
function _getAssociatedLabel(el) {
  // label[for="id"] 방식
  if (el.id) {
    const label = document.querySelector('label[for="' + el.id + '"]');
    if (label) {
      const text = Array.from(label.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent.trim())
        .filter(Boolean)
        .join(' ');
      if (text) return text;
    }
  }
  // <label> 안에 input이 포함된 방식
  const parentLabel = el.closest('label');
  if (parentLabel) {
    const text = Array.from(parentLabel.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent.trim())
      .filter(Boolean)
      .join(' ');
    if (text) return text;
  }
  return '';
}

// ── 레이블 추출 헬퍼 ─────────────────────────────────────────────
function _getLabel(el) {
  // select: 선택된 option 텍스트 사용 (전체 option 목록 concat 방지)
  if (el.tagName.toLowerCase() === 'select') {
    const opt = el.options[el.selectedIndex];
    const text = opt ? opt.text.trim() : '';
    return (text || _getAssociatedLabel(el) || el.getAttribute('placeholder') || '').slice(0, LABEL_MAX_LEN);
  }
  // 직계 텍스트 노드만 추출 (자식 태그 텍스트 제외 → 컨테이너 div 노이즈 방지)
  const directText = Array.from(el.childNodes)
    .filter((n) => n.nodeType === Node.TEXT_NODE)
    .map((n) => n.textContent.trim())
    .filter(Boolean)
    .join(' ');
  return (
    el.getAttribute('aria-label') ||
    el.title ||
    directText ||
    _getAssociatedLabel(el) ||
    el.getAttribute('placeholder') ||
    (el.textContent || '').trim().split('\n')[0].trim() ||
    el.getAttribute('alt') ||
    ''
  ).slice(0, LABEL_MAX_LEN);
}

// ── 클릭 캡처 (capture phase) ─────────────────────────────────────
document.addEventListener('click', (e) => {
  const el = e.target.closest('button, a, [role="button"]') || e.target;
  _addActionLog({
    type: 'click',
    tag: el.tagName.toLowerCase(),
    id: el.id || '',
    className: el.className ? el.className.trim().split(/\s+/)[0] : '',
    label: _getLabel(el),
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
