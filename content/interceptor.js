'use strict';
/**
 * content/interceptor.js
 * 역할: fetch / XMLHttpRequest / console.error·warn 인터셉트 + FIFO 로그 저장소
 *
 * 실행 컨텍스트: world "MAIN" (페이지 컨텍스트)
 *   → window.fetch, XMLHttpRequest, console 을 직접 Monkey Patch 할 수 있음
 *
 * 제약사항 (MV3 / 코딩 규칙)
 *   - eval() 사용 금지
 *   - 인라인 스크립트 금지
 *   - 상태는 이 Content Script 메모리에만 보관 (Background SW 저장 금지)
 *   - 300줄 이내 유지
 */

// ── 상수 ─────────────────────────────────────────────────────────
const MAX_NETWORK_LOGS = 10;  // networkLogs 최대 보관 건수 (스펙 3-2)
const MAX_CONSOLE_LOGS = 5;   // consoleLogs 최대 보관 건수 (스펙 3-2)
const BODY_MAX_LEN = 500;

// ── FIFO 로그 저장소 ──────────────────────────────────────────────
/**
 * @type {{ networkLogs: NetworkEntry[], consoleLogs: ConsoleEntry[] }}
 *
 * NetworkEntry: { method, status, url, responseBody, duration, timestamp }
 * ConsoleEntry:  { level, message, timestamp }
 */
const _store = {
  networkLogs: [],
  consoleLogs: [],
};

/**
 * networkLogs에 항목 추가. MAX_LOGS 초과 시 가장 오래된 항목 제거 (FIFO).
 * @param {object} entry
 */
function _addNetworkLog(entry) {
  _store.networkLogs.push(entry);
  if (_store.networkLogs.length > MAX_NETWORK_LOGS) {
    _store.networkLogs.shift();
  }
}

/**
 * consoleLogs에 항목 추가. MAX_LOGS 초과 시 가장 오래된 항목 제거 (FIFO).
 * @param {object} entry
 */
function _addConsoleLog(entry) {
  _store.consoleLogs.push(entry);
  if (_store.consoleLogs.length > MAX_CONSOLE_LOGS) {
    _store.consoleLogs.shift();
  }
}

// ── fetch Monkey Patch ────────────────────────────────────────────
// 주의: _originalFetch는 모듈 로드 시점에 캡처됨
//       (테스트에서는 global.fetch = mockFn 으로 주입)
const _originalFetch = window.fetch.bind(window);

window.fetch = async function (...args) {
  const _start = performance.now();
  const response = await _originalFetch(...args);
  const duration = Math.round(performance.now() - _start);

  const contentType = (response.headers && response.headers.get('content-type')) || '';
  const isError = response.status >= 400;
  const isJsonSuccess = response.status >= 200 && response.status < 300 && contentType.includes('application/json');

  if (isError || isJsonSuccess) {
    // URL 추출: 문자열 | Request 객체 모두 처리
    const url =
      typeof args[0] === 'string' ? args[0]
      : args[0] && args[0].url ? args[0].url
      : String(args[0]);

    const method = (
      (args[1] && args[1].method) ||
      (args[0] && args[0].method) ||
      'GET'
    ).toUpperCase();

    // 요청 바디 추출 (타입별 처리)
    const requestBody = (() => {
      const body = (args[1] && args[1].body) !== undefined ? args[1].body : null;
      if (body === null || body === undefined) return '';
      if (typeof body === 'string') return body.slice(0, BODY_MAX_LEN);
      if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams)
        return body.toString().slice(0, BODY_MAX_LEN);
      if (typeof FormData !== 'undefined' && body instanceof FormData)
        return '(FormData — cURL 미지원)';
      return '(Binary — cURL 미지원)';
    })();

    // 고유 ID (raw/masked 매칭용)
    const id = (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);

    let responseBody = '';
    try {
      const text = await response.clone().text();
      responseBody = text.slice(0, BODY_MAX_LEN);
    } catch (_) {
      // body 읽기 실패 시 빈 문자열 유지
    }

    _addNetworkLog({ id, method, status: response.status, url, requestBody, responseBody, duration, timestamp: new Date().toISOString() });
  }

  return response;
};

// ── XHR Monkey Patch ──────────────────────────────────────────────
// readyState === 4 (DONE) 이고 status >= 400 일 때만 캡처
const _originalXHROpen = XMLHttpRequest.prototype.open;
const _originalXHRSend = XMLHttpRequest.prototype.send;

XMLHttpRequest.prototype.open = function (method, url, ...rest) {
  // _cc 접두사: 내부 추적 속성 (페이지 코드와의 충돌 방지)
  this._ccMethod = method;
  this._ccUrl = url;
  this._ccId = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
  return _originalXHROpen.apply(this, [method, url, ...rest]);
};

XMLHttpRequest.prototype.send = function (...args) {
  const _start = performance.now();

  // 요청 바디 추출
  const body = args[0];
  if (typeof body === 'string') {
    this._ccRequestBody = body.slice(0, BODY_MAX_LEN);
  } else if (body && typeof FormData !== 'undefined' && body instanceof FormData) {
    this._ccRequestBody = '(FormData — cURL 미지원)';
  } else {
    this._ccRequestBody = '';
  }

  this.addEventListener('readystatechange', () => {
    if (this.readyState !== 4) return;

    const contentType = (this.getResponseHeader && this.getResponseHeader('content-type')) || '';
    const isError = this.status >= 400;
    const isJsonSuccess = this.status >= 200 && this.status < 300 && contentType.includes('application/json');

    if (isError || isJsonSuccess) {
      _addNetworkLog({
        id: this._ccId || '',
        method: (this._ccMethod || 'GET').toUpperCase(),
        status: this.status,
        url: this._ccUrl || '',
        requestBody: this._ccRequestBody || '',
        responseBody: (this.responseText || '').slice(0, BODY_MAX_LEN),
        duration: Math.round(performance.now() - _start),
        timestamp: new Date().toISOString(),
      });
    }
  });
  return _originalXHRSend.apply(this, args);
};

// ── console Monkey Patch ──────────────────────────────────────────
const _originalConsoleError = console.error;
const _originalConsoleWarn = console.warn;

console.error = function (...args) {
  _addConsoleLog({
    level: 'error',
    message: args.map(String).join(' '),
    timestamp: new Date().toISOString(),
  });
  return _originalConsoleError.apply(console, args);
};

console.warn = function (...args) {
  _addConsoleLog({
    level: 'warn',
    message: args.map(String).join(' '),
    timestamp: new Date().toISOString(),
  });
  return _originalConsoleWarn.apply(console, args);
};

// ── bridge.js (ISOLATED) 로부터 CC_GET_LOGS 수신 ─────────────────
// chrome.runtime API 대신 window.postMessage 를 사용하는 이유:
//   이 스크립트는 world:"MAIN" 이므로 chrome.runtime.onMessage 수신 불가.
//   bridge.js (ISOLATED world) 가 SW 메시지를 대신 수신한 뒤
//   window.postMessage 로 이 스크립트에 요청을 전달한다.
window.addEventListener('message', (event) => {
  // 동일 탭의 메시지만 처리
  if (event.source !== window) return;
  if (!event.data || event.data.type !== 'CC_GET_LOGS') return;

  const { nonce } = event.data;

  window.postMessage({
    type: 'CC_LOGS_RESPONSE',
    nonce,
    payload: {
      networkLogs: [..._store.networkLogs],
      consoleLogs: [..._store.consoleLogs],
    },
  }, '*');
});

// ── 테스트 전용 export ────────────────────────────────────────────
// Node.js(Jest) 환경에서만 활성화; 브라우저에서는 module 이 undefined
if (typeof module !== 'undefined') {
  module.exports = { _store, _addNetworkLog, _addConsoleLog };
}
