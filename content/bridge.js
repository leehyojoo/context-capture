'use strict';
/**
 * content/bridge.js
 * 역할: ISOLATED world ↔ MAIN world 메시지 중계 브릿지
 *
 * 통신 흐름:
 *   Background SW ──sendMessage({type:'GET_LOGS'})──▶ bridge.js (ISOLATED)
 *     ├─ postMessage({ type:'CC_GET_LOGS',    nonce:uuid-A }) ─▶ interceptor.js (MAIN)
 *     └─ postMessage({ type:'CC_GET_ACTIONS', nonce:uuid-B }) ─▶ action-tracker.js (MAIN)
 *     └─ sendResponse({ networkLogs, consoleLogs, actionLogs })
 */

const TIMEOUT_MS = 2000;

/**
 * window.postMessage 로 요청을 보내고 지정 응답 타입을 기다린다.
 * @param {string} requestType   'CC_GET_LOGS' | 'CC_GET_ACTIONS'
 * @param {string} responseType  'CC_LOGS_RESPONSE' | 'CC_ACTIONS_RESPONSE'
 * @param {string} nonce         crypto.randomUUID()
 * @param {Function} onResult    (payload: object) => void  — 결과 콜백
 */
function requestFromMain(requestType, responseType, nonce, onResult) {
  let settled = false;

  function onWindowMessage(event) {
    if (event.source !== window) return;
    if (!event.data || event.data.type !== responseType) return;
    if (event.data.nonce !== nonce) return;

    window.removeEventListener('message', onWindowMessage);
    settled = true;
    onResult(event.data.payload || {});
  }

  window.addEventListener('message', onWindowMessage);
  window.postMessage({ type: requestType, nonce }, '*');

  setTimeout(() => {
    if (settled) return;
    window.removeEventListener('message', onWindowMessage);
    console.warn(`[CC:bridge] ${responseType} 타임아웃 — MAIN world 응답 없음 (${requestType})`);
    onResult({});
  }, TIMEOUT_MS);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type !== 'GET_LOGS') return false;

  const nonceA = crypto.randomUUID();
  const nonceB = crypto.randomUUID();

  let logsResult = null;
  let actionsResult = null;

  function tryRespond() {
    if (logsResult === null || actionsResult === null) return;
    sendResponse({
      networkLogs: logsResult.networkLogs  || [],
      consoleLogs: logsResult.consoleLogs  || [],
      actionLogs:  actionsResult.actionLogs || [],
    });
  }

  requestFromMain('CC_GET_LOGS',    'CC_LOGS_RESPONSE',    nonceA, (payload) => {
    logsResult = payload;
    tryRespond();
  });
  requestFromMain('CC_GET_ACTIONS', 'CC_ACTIONS_RESPONSE', nonceB, (payload) => {
    actionsResult = payload;
    tryRespond();
  });

  return true; // 비동기 sendResponse 채널 유지
});
