'use strict';
/**
 * popup/curl-builder.js
 * 역할: NetworkEntry → cURL 명령어 문자열 변환 (순수 함수)
 *
 * 변환 규칙:
 *   - GET + body 없음  : curl "url"
 *   - METHOD + body 있음: curl -X METHOD "url" \↵  -d 'body'
 *   - METHOD + body 없음: curl -X METHOD "url"
 *   - URL 내 큰따옴표: \" 이스케이프
 *   - body 내 작은따옴표: '\'' 이스케이프
 *   - 미지원 body(FormData, Binary): -d 생략
 */

const _UNSUPPORTED_BODY_PREFIXES = ['(FormData', '(Binary'];

/**
 * @param {{ method: string, url: string, requestBody: string }} entry
 * @returns {string}
 */
function buildCurl(entry) {
  const method = (entry.method || 'GET').toUpperCase();
  const url = (entry.url || '').replace(/"/g, '\\"');
  const body = entry.requestBody || '';

  const isUnsupported = _UNSUPPORTED_BODY_PREFIXES.some((p) => body.startsWith(p));
  const hasBody = body.length > 0 && !isUnsupported;
  const escapedBody = body.replace(/'/g, "'\\''");

  if (method === 'GET' && !hasBody) {
    return `curl "${url}"`;
  }

  if (!hasBody) {
    return `curl -X ${method} "${url}"`;
  }

  return `curl -X ${method} "${url}" \\\n  -d '${escapedBody}'`;
}

if (typeof module !== 'undefined') module.exports = { buildCurl };
