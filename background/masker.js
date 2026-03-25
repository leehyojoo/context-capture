'use strict';
/**
 * background/masker.js
 * 역할: 네트워크 로그 / 콘솔 로그에서 민감 정보를 자동으로 *** 로 치환하는 순수 함수 모듈
 *
 * 규칙:
 *   - 마스킹은 반드시 Background SW에서만 수행 (Content Script는 raw data 보관)
 *   - 모든 정규식은 gi 플래그 사용 (대소문자 무시 + 전체 치환)
 *   - 원본 객체/배열 불변 유지 (스프레드 복사 후 반환)
 */

// ── 민감 키 목록 ──────────────────────────────────────────────────
/**
 * JSON 본문 및 헤더에서 마스킹할 키 목록 (대소문자 무관)
 * 키 추가 시 이 배열에만 항목을 추가하면 된다.
 */
const SENSITIVE_KEYS = [
  'authorization',
  'x-auth-token',
  'x-api-key',
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'cookie',
  'set-cookie',
  'password',
  'passwd',
  'secret',
  'ssn',
  'cvv',
];

/** 헤더 키 비교용 소문자 Set */
const SENSITIVE_HEADER_KEYS_LC = new Set(SENSITIVE_KEYS);

// ── 정규식 (한 번만 컴파일) ───────────────────────────────────────
/**
 * JSON 본문 내 민감 키-값 패턴 (gi 플래그: 대소문자 무시 + 전체 치환)
 * 입력: {"password":"secret123","name":"홍길동"}
 * 출력: {"password":"***","name":"홍길동"}
 */
const SENSITIVE_JSON_RE = new RegExp(
  '("(?:' + SENSITIVE_KEYS.join('|') + ')"\\s*:\\s*)"[^"]*"',
  'gi',
);

/**
 * 콘솔 메시지 내 민감 패턴 (key=value 또는 key: value 형식)
 * 입력: "password: secret123"  →  "password: ***"
 *       "token=eyJhbGci..."    →  "token=***"
 */
const SENSITIVE_CONSOLE_RE = new RegExp(
  '(?:' + SENSITIVE_KEYS.join('|') + ')\\s*[=:]\\s*\\S+',
  'gi',
);

// ── 공개 API ──────────────────────────────────────────────────────

/**
 * JSON 문자열 내 민감 키-값 쌍을 *** 로 치환한다.
 * 중첩 JSON도 정규식으로 처리한다.
 *
 * @param {string|null} jsonString
 * @returns {string}
 */
function maskJsonBody(jsonString) {
  if (!jsonString) return '';
  return jsonString.replace(SENSITIVE_JSON_RE, '$1"***"');
}

/**
 * HTTP 헤더 객체(key-value 맵)에서 민감 헤더 값을 *** 로 치환한다.
 * 원본 객체를 변경하지 않고 새 객체를 반환한다.
 *
 * @param {Record<string, string>|null} headersObject
 * @returns {Record<string, string>}
 */
function maskHeaders(headersObject) {
  if (!headersObject) return {};
  const result = {};
  for (const [key, value] of Object.entries(headersObject)) {
    result[key] = SENSITIVE_HEADER_KEYS_LC.has(key.toLowerCase()) ? '***' : value;
  }
  return result;
}

/**
 * NetworkEntry 배열 전체에 마스킹을 적용한다.
 * - responseBody: JSON 마스킹
 * - requestHeaders: 헤더 마스킹
 * 원본 배열과 각 항목을 변경하지 않는다.
 *
 * @param {object[]} logs
 * @returns {object[]}
 */
function maskNetworkLogs(logs) {
  return logs.map((entry) => ({
    ...entry,
    requestBody: maskJsonBody(entry.requestBody || ''),
    responseBody: maskJsonBody(entry.responseBody),
    requestHeaders: entry.requestHeaders ? maskHeaders(entry.requestHeaders) : undefined,
    // id는 스프레드로 그대로 복사 (raw/masked 매칭 키이므로 변경 금지)
  }));
}

/**
 * ActionEntry 배열을 얕은 복사하여 반환한다.
 * 현재 액션 로그에는 민감 정보가 포함되지 않으므로 pass-through 처리.
 * 추후 민감 필드가 추가될 경우 이 함수에서 마스킹 로직을 확장한다.
 *
 * @param {object[]} logs
 * @returns {object[]}
 */
function maskActionLogs(logs) {
  return logs.map((entry) => ({ ...entry }));
}

/**
 * ConsoleEntry 배열의 message 내 민감 패턴을 *** 로 치환한다.
 * 원본 배열과 각 항목을 변경하지 않는다.
 *
 * @param {object[]} logs
 * @returns {object[]}
 */
function maskConsoleLogs(logs) {
  return logs.map((entry) => ({
    ...entry,
    message: entry.message
      ? entry.message.replace(SENSITIVE_CONSOLE_RE, (match) => {
          const sepIdx = match.search(/[=:]/);
          const key = match.slice(0, sepIdx);
          const sep = match[sepIdx];
          return key + sep + '***';
        })
      : entry.message,
  }));
}

// ── Export ────────────────────────────────────────────────────────
// Jest(Node.js): module.exports 사용
// Classic Service Worker(importScripts): self.Masker 에 노출
const _maskerExports = { maskJsonBody, maskHeaders, maskNetworkLogs, maskConsoleLogs, maskActionLogs };
if (typeof module !== 'undefined') {
  module.exports = _maskerExports;
} else {
  self.Masker = _maskerExports;
}
