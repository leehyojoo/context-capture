'use strict';
/**
 * tests/masker.test.js
 * Background — 민감 정보 마스킹 유틸 단위 테스트
 * TDD: Red → Green → Refactor
 *
 * 검증 대상:
 *   maskJsonBody(jsonString)   — JSON 본문 내 민감 키-값 마스킹
 *   maskHeaders(headersObject) — HTTP 헤더 객체 민감 값 마스킹
 *   maskNetworkLogs(logs)      — NetworkEntry[] 전체 마스킹
 *   maskConsoleLogs(logs)      — ConsoleEntry[] 메시지 내 패턴 마스킹
 */

const { maskJsonBody, maskHeaders, maskNetworkLogs, maskConsoleLogs } = require('../background/masker');

// ════════════════════════════════════════════════════════════════
// 1. maskJsonBody
// ════════════════════════════════════════════════════════════════
describe('maskJsonBody', () => {
  test('password 값을 ***로 마스킹한다', () => {
    const input = JSON.stringify({ password: 'secret123', name: '홍길동' });
    const result = maskJsonBody(input);
    expect(result).toContain('"password":"***"');
    expect(result).toContain('"name":"홍길동"'); // 민감하지 않은 필드 보존
  });

  test('authorization 값을 ***로 마스킹한다', () => {
    const input = JSON.stringify({ authorization: 'Bearer token123', userId: 1 });
    const result = maskJsonBody(input);
    expect(result).toContain('"authorization":"***"');
    expect(result).toContain('"userId":1');
  });

  test('access_token 값을 ***로 마스킹한다', () => {
    const input = JSON.stringify({ access_token: 'eyJhbGci...', expires_in: 3600 });
    const result = maskJsonBody(input);
    expect(result).toContain('"access_token":"***"');
    expect(result).toContain('"expires_in":3600');
  });

  test('refresh_token 값을 ***로 마스킹한다', () => {
    const input = JSON.stringify({ refresh_token: 'rt_abc123' });
    const result = maskJsonBody(input);
    expect(result).toContain('"refresh_token":"***"');
  });

  test('token 값을 ***로 마스킹한다', () => {
    const input = JSON.stringify({ token: 'tok_xyz' });
    const result = maskJsonBody(input);
    expect(result).toContain('"token":"***"');
  });

  test('secret 값을 ***로 마스킹한다', () => {
    const input = JSON.stringify({ secret: 'my_secret_key' });
    const result = maskJsonBody(input);
    expect(result).toContain('"secret":"***"');
  });

  test('대소문자 혼용(PASSWORD, Token) 처리한다', () => {
    const input = '{"PASSWORD":"abc","Token":"xyz","name":"test"}';
    const result = maskJsonBody(input);
    expect(result).toContain('"PASSWORD":"***"');
    expect(result).toContain('"Token":"***"');
    expect(result).toContain('"name":"test"');
  });

  test('민감하지 않은 필드(name, email, id)는 보존한다', () => {
    const input = JSON.stringify({ name: '김철수', email: 'test@test.com', id: 42 });
    const result = maskJsonBody(input);
    expect(result).toContain('"name":"김철수"');
    expect(result).toContain('"email":"test@test.com"');
    expect(result).toContain('"id":42');
  });

  test('중첩 JSON {"data": {"token": "abc"}} 을 마스킹한다', () => {
    const input = JSON.stringify({ data: { token: 'abc', user: 'hong' } });
    const result = maskJsonBody(input);
    expect(result).toContain('"token":"***"');
    expect(result).toContain('"user":"hong"');
  });

  test('여러 민감 필드를 한 번에 마스킹한다 (gi 플래그)', () => {
    const input = JSON.stringify({ password: 'p1', token: 't1', name: 'n1' });
    const result = maskJsonBody(input);
    expect(result).toContain('"password":"***"');
    expect(result).toContain('"token":"***"');
    expect(result).toContain('"name":"n1"');
  });

  test('빈 문자열 입력 시 빈 문자열을 반환한다', () => {
    expect(maskJsonBody('')).toBe('');
  });

  test('null 입력 시 에러 없이 빈 문자열을 반환한다', () => {
    expect(() => maskJsonBody(null)).not.toThrow();
    expect(maskJsonBody(null)).toBe('');
  });

  test('유효하지 않은 JSON 입력 시 원본 문자열을 반환한다', () => {
    const invalidJson = '{not valid json}';
    expect(() => maskJsonBody(invalidJson)).not.toThrow();
    // 파싱 불가 시 정규식으로라도 처리하거나 원본 반환
    expect(typeof maskJsonBody(invalidJson)).toBe('string');
  });
});

// ════════════════════════════════════════════════════════════════
// 2. maskHeaders
// ════════════════════════════════════════════════════════════════
describe('maskHeaders', () => {
  test('Authorization 헤더 값을 ***로 마스킹한다', () => {
    const headers = { Authorization: 'Bearer eyJhbGci...', 'Content-Type': 'application/json' };
    const result = maskHeaders(headers);
    expect(result['Authorization']).toBe('***');
    expect(result['Content-Type']).toBe('application/json');
  });

  test('x-auth-token 헤더 값을 ***로 마스킹한다', () => {
    const headers = { 'x-auth-token': 'token_abc', Accept: 'application/json' };
    const result = maskHeaders(headers);
    expect(result['x-auth-token']).toBe('***');
    expect(result['Accept']).toBe('application/json');
  });

  test('x-api-key 헤더 값을 ***로 마스킹한다', () => {
    const headers = { 'x-api-key': 'key_12345', 'Content-Length': '128' };
    const result = maskHeaders(headers);
    expect(result['x-api-key']).toBe('***');
    expect(result['Content-Length']).toBe('128');
  });

  test('cookie 헤더 값을 ***로 마스킹한다', () => {
    const headers = { cookie: 'session=abc123; theme=dark' };
    const result = maskHeaders(headers);
    expect(result['cookie']).toBe('***');
  });

  test('set-cookie 헤더 값을 ***로 마스킹한다', () => {
    const headers = { 'set-cookie': 'session=xyz; HttpOnly' };
    const result = maskHeaders(headers);
    expect(result['set-cookie']).toBe('***');
  });

  test('대소문자 혼용 헤더를 처리한다 (AUTHORIZATION)', () => {
    const headers = { AUTHORIZATION: 'Basic abc' };
    const result = maskHeaders(headers);
    expect(result['AUTHORIZATION']).toBe('***');
  });

  test('민감하지 않은 헤더는 보존한다', () => {
    const headers = { 'Content-Type': 'application/json', Accept: '*/*', 'User-Agent': 'Chrome' };
    const result = maskHeaders(headers);
    expect(result['Content-Type']).toBe('application/json');
    expect(result['Accept']).toBe('*/*');
    expect(result['User-Agent']).toBe('Chrome');
  });

  test('빈 객체 입력 시 빈 객체를 반환한다', () => {
    expect(maskHeaders({})).toEqual({});
  });

  test('null 입력 시 에러 없이 빈 객체를 반환한다', () => {
    expect(() => maskHeaders(null)).not.toThrow();
    expect(maskHeaders(null)).toEqual({});
  });

  test('원본 객체를 변경하지 않는다 (불변성)', () => {
    const headers = { Authorization: 'Bearer token' };
    const original = { ...headers };
    maskHeaders(headers);
    expect(headers).toEqual(original);
  });
});

// ════════════════════════════════════════════════════════════════
// 3. maskNetworkLogs
// ════════════════════════════════════════════════════════════════
describe('maskNetworkLogs', () => {
  const makeEntry = (overrides = {}) => ({
    method: 'POST',
    status: 401,
    url: 'https://api.example.com/login',
    responseBody: JSON.stringify({ access_token: 'tok123', message: 'ok' }),
    requestHeaders: { Authorization: 'Bearer tok123', 'Content-Type': 'application/json' },
    timestamp: '2026-03-11T00:00:00.000Z',
    ...overrides,
  });

  test('responseBody 내 민감 필드를 마스킹한다', () => {
    const logs = [makeEntry()];
    const result = maskNetworkLogs(logs);
    expect(result[0].responseBody).toContain('"access_token":"***"');
    expect(result[0].responseBody).toContain('"message":"ok"');
  });

  test('requestHeaders 내 민감 헤더를 마스킹한다', () => {
    const logs = [makeEntry()];
    const result = maskNetworkLogs(logs);
    expect(result[0].requestHeaders['Authorization']).toBe('***');
    expect(result[0].requestHeaders['Content-Type']).toBe('application/json');
  });

  test('requestHeaders가 없는 항목도 에러 없이 처리한다', () => {
    const logs = [makeEntry({ requestHeaders: undefined })];
    expect(() => maskNetworkLogs(logs)).not.toThrow();
  });

  test('빈 배열 입력 시 빈 배열을 반환한다', () => {
    expect(maskNetworkLogs([])).toEqual([]);
  });

  test('원본 배열을 변경하지 않는다 (불변성)', () => {
    const logs = [makeEntry()];
    const originalBody = logs[0].responseBody;
    maskNetworkLogs(logs);
    expect(logs[0].responseBody).toBe(originalBody);
  });

  test('민감하지 않은 필드(url, method, status, timestamp)는 보존한다', () => {
    const entry = makeEntry({ responseBody: '{"result":"ok"}' });
    const result = maskNetworkLogs([entry]);
    expect(result[0].method).toBe('POST');
    expect(result[0].status).toBe(401);
    expect(result[0].url).toBe('https://api.example.com/login');
    expect(result[0].timestamp).toBe('2026-03-11T00:00:00.000Z');
  });

  test('requestBody 내 민감 필드를 마스킹한다', () => {
    const logs = [makeEntry({
      requestBody: JSON.stringify({ password: 'secret', email: 'a@b.com' }),
    })];
    const result = maskNetworkLogs(logs);
    expect(result[0].requestBody).toContain('"password":"***"');
    expect(result[0].requestBody).toContain('"email":"a@b.com"');
  });

  test('id 필드는 마스킹 없이 그대로 보존한다', () => {
    const logs = [makeEntry({ id: 'uuid-abc-123', requestBody: '' })];
    const result = maskNetworkLogs(logs);
    expect(result[0].id).toBe('uuid-abc-123');
  });

  test('requestBody가 undefined인 항목도 에러 없이 처리한다', () => {
    const logs = [makeEntry({ requestBody: undefined })];
    expect(() => maskNetworkLogs(logs)).not.toThrow();
    expect(result => result).not.toThrow;
  });
});

// ════════════════════════════════════════════════════════════════
// 4. maskConsoleLogs
// ════════════════════════════════════════════════════════════════
describe('maskConsoleLogs', () => {
  test('message 내 password 패턴을 마스킹한다', () => {
    const logs = [{ level: 'error', message: 'password: secret123', timestamp: '' }];
    const result = maskConsoleLogs(logs);
    expect(result[0].message).not.toContain('secret123');
    expect(result[0].message).toContain('***');
  });

  test('message 내 token 패턴을 마스킹한다', () => {
    const logs = [{ level: 'warn', message: 'token=eyJhbGci...', timestamp: '' }];
    const result = maskConsoleLogs(logs);
    expect(result[0].message).toContain('***');
  });

  test('민감 정보 없는 메시지는 그대로 보존한다', () => {
    const logs = [{ level: 'error', message: 'Network error: 404 Not Found', timestamp: '' }];
    const result = maskConsoleLogs(logs);
    expect(result[0].message).toBe('Network error: 404 Not Found');
  });

  test('빈 배열 입력 시 빈 배열을 반환한다', () => {
    expect(maskConsoleLogs([])).toEqual([]);
  });

  test('level과 timestamp는 그대로 보존한다', () => {
    const logs = [{ level: 'warn', message: 'password=abc', timestamp: '2026-03-11T00:00:00.000Z' }];
    const result = maskConsoleLogs(logs);
    expect(result[0].level).toBe('warn');
    expect(result[0].timestamp).toBe('2026-03-11T00:00:00.000Z');
  });

  test('원본 배열을 변경하지 않는다 (불변성)', () => {
    const logs = [{ level: 'error', message: 'password=secret', timestamp: '' }];
    const originalMsg = logs[0].message;
    maskConsoleLogs(logs);
    expect(logs[0].message).toBe(originalMsg);
  });
});

// ════════════════════════════════════════════════════════════════
// 5. maskActionLogs
// ════════════════════════════════════════════════════════════════
describe('maskActionLogs', () => {
  const { maskActionLogs } = require('../background/masker');

  test('ActionEntry 배열을 그대로 복사하여 반환한다', () => {
    const logs = [
      { type: 'click', tag: 'button', id: 'btn', label: '로그인', timestamp: '2026-01-01T00:00:00.000Z' },
    ];
    const result = maskActionLogs(logs);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual(logs[0]);
    expect(result).not.toBe(logs);
  });

  test('빈 배열을 받으면 빈 배열을 반환한다', () => {
    expect(maskActionLogs([])).toEqual([]);
  });
});
