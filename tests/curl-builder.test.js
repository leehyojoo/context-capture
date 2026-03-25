'use strict';
/**
 * tests/curl-builder.test.js
 * popup/curl-builder.js 단위 테스트
 */

const { buildCurl } = require('../popup/curl-builder');

describe('buildCurl', () => {
  test('GET, body 없음 — curl "url"', () => {
    expect(buildCurl({ method: 'GET', url: 'https://api.example.com/users', requestBody: '' }))
      .toBe('curl "https://api.example.com/users"');
  });

  test('POST, JSON body — -X POST -d', () => {
    const result = buildCurl({
      method: 'POST',
      url: 'https://api.example.com/login',
      requestBody: '{"email":"user@test.com","password":"1234"}',
    });
    expect(result).toContain('-X POST');
    expect(result).toContain('"https://api.example.com/login"');
    expect(result).toContain("-d '");
  });

  test('DELETE, body 없음 — curl -X DELETE "url"', () => {
    expect(buildCurl({ method: 'DELETE', url: 'https://api.example.com/users/42', requestBody: '' }))
      .toBe('curl -X DELETE "https://api.example.com/users/42"');
  });

  test('URL에 쿼리스트링 포함 — 큰따옴표로 래핑', () => {
    const result = buildCurl({ method: 'GET', url: 'https://api.example.com/search?q=hello&page=1', requestBody: '' });
    expect(result).toBe('curl "https://api.example.com/search?q=hello&page=1"');
  });

  test('URL에 큰따옴표 포함 — \\" 이스케이프', () => {
    const result = buildCurl({ method: 'GET', url: 'https://api.example.com/path"weird', requestBody: '' });
    expect(result).toContain('\\"');
  });

  test("body에 작은따옴표 포함 — '\\'' 이스케이프", () => {
    const result = buildCurl({
      method: 'POST',
      url: 'https://api.example.com/q',
      requestBody: "it's fine",
    });
    expect(result).toContain("'\\''");
  });

  test('[MASKED] 포함 body — 그대로 출력', () => {
    const result = buildCurl({
      method: 'POST',
      url: 'https://api.example.com/login',
      requestBody: '{"password":"***","email":"a@b.com"}',
    });
    expect(result).toContain('"password":"***"');
  });

  test('(FormData — cURL 미지원) body — -d 생략', () => {
    const result = buildCurl({
      method: 'POST',
      url: 'https://api.example.com/upload',
      requestBody: '(FormData — cURL 미지원)',
    });
    expect(result).not.toContain('-d');
    expect(result).toContain('-X POST');
  });

  test('(Binary — cURL 미지원) body — -d 생략', () => {
    const result = buildCurl({
      method: 'POST',
      url: 'https://api.example.com/blob',
      requestBody: '(Binary — cURL 미지원)',
    });
    expect(result).not.toContain('-d');
  });

  test('PUT, body 있음 — -X PUT -d', () => {
    const result = buildCurl({
      method: 'PUT',
      url: 'https://api.example.com/users/1',
      requestBody: '{"name":"홍길동"}',
    });
    expect(result).toContain('-X PUT');
    expect(result).toContain('-d');
  });
});
