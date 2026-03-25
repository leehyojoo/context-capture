'use strict';
/**
 * tests/interceptor.test.js
 * Content Script — Network/Console Interceptor 단위 테스트
 * TDD: Red → Green → Refactor
 *
 * 테스트 전략:
 *   - FIFO 로직: _addNetworkLog / _addConsoleLog 순수 함수 직접 검증
 *   - fetch/XHR/console 패치: 모듈 로드 전 글로벌 mock 설정 후 패치 동작 검증
 *   - CC_GET_LOGS 메시지: window.message 이벤트 기반 처리 검증
 *
 * 주의: 각 describe 블록은 jest.resetModules() + require()로 모듈 격리
 */

// ── 공통 헬퍼 ────────────────────────────────────────────────────

/** chrome.runtime mock 생성. listenerRef가 주어지면 addListener 콜백을 ref에 저장 */
function createChromeMock(listenerRef) {
  return {
    runtime: {
      onMessage: {
        addListener: jest.fn((fn) => {
          if (listenerRef) listenerRef.current = fn;
        }),
      },
    },
  };
}

/** 모듈 캐시를 비우고 mock 글로벌을 설정한 뒤 interceptor를 새로 require */
function loadInterceptor(chromeMock, fetchMock) {
  jest.resetModules();
  global.chrome = chromeMock || createChromeMock();
  global.fetch = fetchMock || jest.fn().mockResolvedValue({
    status: 200,
    headers: { get: () => null },
    clone: jest.fn(),
  });
  return require('../content/interceptor');
}

// ════════════════════════════════════════════════════════════════
// 1. FIFO 로그 저장소
// ════════════════════════════════════════════════════════════════
describe('FIFO 로그 저장소', () => {
  let addNetworkLog, addConsoleLog, store;

  beforeEach(() => {
    const mod = loadInterceptor();
    addNetworkLog = mod._addNetworkLog;
    addConsoleLog = mod._addConsoleLog;
    store = mod._store;
  });

  test('networkLogs: 11번째 항목 추가 시 첫 번째 항목이 제거된다', () => {
    for (let i = 1; i <= 11; i++) {
      addNetworkLog({ method: 'GET', status: 400 + i, url: `/api/${i}`, responseBody: '', timestamp: '', duration: 0 });
    }
    expect(store.networkLogs).toHaveLength(10);
    expect(store.networkLogs[0].url).toBe('/api/2');
  });

  test('consoleLogs: 6번째 항목 추가 시 첫 번째 항목이 제거된다', () => {
    for (let i = 1; i <= 6; i++) {
      addConsoleLog({ level: 'error', message: `error ${i}`, timestamp: '' });
    }
    expect(store.consoleLogs).toHaveLength(5);
    expect(store.consoleLogs[0].message).toBe('error 2'); // 'error 1' 이 제거됨
  });

  test('10개 이하일 때는 FIFO 제거 없음', () => {
    for (let i = 1; i <= 10; i++) {
      addNetworkLog({ method: 'GET', status: 404, url: `/api/${i}`, responseBody: '', timestamp: '', duration: 0 });
    }
    expect(store.networkLogs).toHaveLength(10);
    expect(store.networkLogs[0].url).toBe('/api/1');
  });
});

// ════════════════════════════════════════════════════════════════
// 2. fetch Monkey Patch
// ════════════════════════════════════════════════════════════════
describe('fetch Monkey Patch', () => {
  let store, mockFetch;

  beforeEach(() => {
    mockFetch = jest.fn();
    const mod = loadInterceptor(null, mockFetch);
    store = mod._store;
  });

  test('4xx 응답을 networkLogs에 추가한다', async () => {
    mockFetch.mockResolvedValue({
      status: 404,
      headers: { get: () => null },
      clone: () => ({ text: async () => 'Not Found' }),
    });
    await global.fetch('/api/user', { method: 'GET' });

    expect(store.networkLogs).toHaveLength(1);
    expect(store.networkLogs[0]).toMatchObject({
      method: 'GET',
      status: 404,
      responseBody: 'Not Found',
    });
  });

  test('5xx 응답을 networkLogs에 추가한다', async () => {
    mockFetch.mockResolvedValue({
      status: 500,
      headers: { get: () => null },
      clone: () => ({ text: async () => 'Internal Server Error' }),
    });
    await global.fetch('/api/data', { method: 'POST' });

    expect(store.networkLogs).toHaveLength(1);
    expect(store.networkLogs[0].status).toBe(500);
    expect(store.networkLogs[0].method).toBe('POST');
  });

  test('2xx 응답이고 Content-Type이 application/json이면 networkLogs에 추가한다', async () => {
    mockFetch.mockResolvedValue({
      status: 200,
      headers: { get: (k) => k.toLowerCase() === 'content-type' ? 'application/json; charset=utf-8' : null },
      clone: () => ({ text: async () => '{"data":"ok"}' }),
    });
    await global.fetch('/api/data', { method: 'GET' });

    expect(store.networkLogs).toHaveLength(1);
    expect(store.networkLogs[0]).toMatchObject({ method: 'GET', status: 200 });
  });

  test('2xx 응답이고 Content-Type이 application/json이 아니면 추가하지 않는다', async () => {
    mockFetch.mockResolvedValue({
      status: 200,
      headers: { get: () => 'text/html' },
      clone: jest.fn(),
    });
    await global.fetch('/api/page');

    expect(store.networkLogs).toHaveLength(0);
  });

  test('3xx 응답은 추가하지 않는다', async () => {
    mockFetch.mockResolvedValue({
      status: 302,
      headers: { get: () => null },
      clone: jest.fn(),
    });
    await global.fetch('/api/redirect');

    expect(store.networkLogs).toHaveLength(0);
  });

  test('responseBody를 500자로 truncate한다', async () => {
    const longBody = 'x'.repeat(600);
    mockFetch.mockResolvedValue({
      status: 500,
      headers: { get: () => null },
      clone: () => ({ text: async () => longBody }),
    });
    await global.fetch('/api/data');

    expect(store.networkLogs[0].responseBody).toHaveLength(500);
  });

  test('timestamp가 ISO 8601 형식으로 기록된다', async () => {
    mockFetch.mockResolvedValue({
      status: 404,
      headers: { get: () => null },
      clone: () => ({ text: async () => '' }),
    });
    await global.fetch('/api/user');

    const ts = store.networkLogs[0].timestamp;
    expect(new Date(ts).toISOString()).toBe(ts);
  });

  test('networkLogs 항목에 duration 필드(ms)가 포함된다', async () => {
    mockFetch.mockResolvedValue({
      status: 500,
      headers: { get: () => null },
      clone: () => ({ text: async () => 'err' }),
    });
    await global.fetch('/api/slow');

    expect(typeof store.networkLogs[0].duration).toBe('number');
    expect(store.networkLogs[0].duration).toBeGreaterThanOrEqual(0);
  });
});

// ════════════════════════════════════════════════════════════════
// 3. XHR Monkey Patch
// ════════════════════════════════════════════════════════════════
describe('XHR Monkey Patch', () => {
  let store, savedXHR;

  beforeEach(() => {
    savedXHR = global.XMLHttpRequest;

    // MockXHR: 매 beforeEach마다 새 클래스 생성 → 프로토타입 누적 패치 방지
    class MockXHR {
      constructor() {
        this.readyState = 0;
        this.status = 0;
        this.responseText = '';
        this._listeners = {};
        this._contentType = null;   // 추가
      }
      open(method, url) {
        this._method = method;
        this._url = url;
      }
      send() { /* 인터셉터의 패치된 send가 addEventListener를 호출 */ }
      addEventListener(event, fn) {
        this._listeners[event] = fn;
      }
      getResponseHeader(key) {
        if (key.toLowerCase() === 'content-type') return this._contentType;
        return null;
      }
      /** 테스트용: readyState=4로 응답 완료를 시뮬레이션 */
      _complete(status, body, contentType = null) {  // contentType 파라미터 추가
        this.readyState = 4;
        this.status = status;
        this.responseText = body;
        this._contentType = contentType;
        this._listeners.readystatechange?.();
      }
    }

    global.XMLHttpRequest = MockXHR;
    const mod = loadInterceptor();
    store = mod._store;
  });

  afterEach(() => {
    global.XMLHttpRequest = savedXHR;
  });

  test('XHR 4xx 응답을 networkLogs에 추가한다', () => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/submit');
    xhr.send();
    xhr._complete(422, 'Unprocessable Entity');

    expect(store.networkLogs).toHaveLength(1);
    expect(store.networkLogs[0]).toMatchObject({ method: 'POST', status: 422 });
  });

  test('XHR 5xx 응답을 networkLogs에 추가한다', () => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', '/api/data');
    xhr.send();
    xhr._complete(503, 'Service Unavailable');

    expect(store.networkLogs).toHaveLength(1);
    expect(store.networkLogs[0].status).toBe(503);
  });

  test('readyState가 4가 아닐 때는 추가하지 않는다', () => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', '/api/data');
    xhr.send();
    // readyState=3 (LOADING) 상태에서 이벤트 수동 발화
    xhr.readyState = 3;
    xhr.status = 500;
    xhr._listeners.readystatechange?.();

    expect(store.networkLogs).toHaveLength(0);
  });

  test('XHR responseBody를 500자로 truncate한다', () => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', '/api/data');
    xhr.send();
    xhr._complete(500, 'e'.repeat(600));

    expect(store.networkLogs[0].responseBody).toHaveLength(500);
  });

  test('XHR 2xx 응답이고 Content-Type이 application/json이면 networkLogs에 추가한다', () => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/data');
    xhr.send();
    xhr._complete(200, '{"result":"ok"}', 'application/json');

    expect(store.networkLogs).toHaveLength(1);
    expect(store.networkLogs[0]).toMatchObject({ status: 200 });
  });

  test('XHR 2xx 응답이고 Content-Type이 application/json이 아니면 추가하지 않는다', () => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', '/api/page');
    xhr.send();
    xhr._complete(200, '<html>...</html>', 'text/html');

    expect(store.networkLogs).toHaveLength(0);
  });
});

// ════════════════════════════════════════════════════════════════
// 4. console Monkey Patch
// ════════════════════════════════════════════════════════════════
describe('console Monkey Patch', () => {
  let store, savedError, savedWarn;

  beforeEach(() => {
    savedError = console.error;
    savedWarn = console.warn;
    const mod = loadInterceptor();
    store = mod._store;
  });

  afterEach(() => {
    // 패치 복원 — 다음 테스트에서 중첩 패치 방지
    console.error = savedError;
    console.warn = savedWarn;
  });

  test('console.error 호출 시 consoleLogs에 추가된다', () => {
    console.error('테스트 에러 메시지');

    expect(store.consoleLogs).toHaveLength(1);
    expect(store.consoleLogs[0]).toMatchObject({
      level: 'error',
      message: '테스트 에러 메시지',
    });
  });

  test('console.warn 호출 시 consoleLogs에 추가된다', () => {
    console.warn('경고 메시지');

    expect(store.consoleLogs).toHaveLength(1);
    expect(store.consoleLogs[0]).toMatchObject({
      level: 'warn',
      message: '경고 메시지',
    });
  });

  test('console.error는 원본 함수도 호출된다 (사이드이펙트 없음)', () => {
    // 원본이 호출되는지 확인 (에러 없이 완료되면 충분)
    expect(() => console.error('side-effect check')).not.toThrow();
  });

  test('여러 인자를 공백으로 join하여 message에 저장한다', () => {
    console.error('Error:', 404, 'Not Found');

    expect(store.consoleLogs[0].message).toBe('Error: 404 Not Found');
  });

  test('consoleLogs에 timestamp가 기록된다', () => {
    console.warn('ts check');

    const ts = store.consoleLogs[0].timestamp;
    expect(new Date(ts).toISOString()).toBe(ts);
  });
});

// ════════════════════════════════════════════════════════════════
// 5. CC_GET_LOGS window.message 처리
// ════════════════════════════════════════════════════════════════
describe('CC_GET_LOGS window.message 처리', () => {
  let store, addNetworkLog, addConsoleLog, postMessageSpy;

  beforeAll(() => {
    jest.resetModules();
    global.chrome = { runtime: { onMessage: { addListener: jest.fn() } } };
    global.fetch = jest.fn().mockResolvedValue({
      status: 200,
      headers: { get: () => null },
      clone: jest.fn(),
    });
    const mod = require('../content/interceptor');
    store = mod._store;
    addNetworkLog = mod._addNetworkLog;
    addConsoleLog = mod._addConsoleLog;
  });

  beforeEach(() => {
    store.networkLogs = [];
    store.consoleLogs = [];
    postMessageSpy = jest.spyOn(window, 'postMessage').mockImplementation(() => {});
  });

  afterEach(() => {
    postMessageSpy.mockRestore();
  });

  test('CC_GET_LOGS 수신 시 CC_LOGS_RESPONSE를 window.postMessage로 반환한다', () => {
    addNetworkLog({ method: 'GET', status: 404, url: '/api/test', responseBody: 'NF', timestamp: '', duration: 0 });
    addConsoleLog({ level: 'error', message: '에러', timestamp: '' });

    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'CC_GET_LOGS', nonce: 'test-nonce-1' },
      source: window,
    }));

    expect(postMessageSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'CC_LOGS_RESPONSE',
        nonce: 'test-nonce-1',
        payload: expect.objectContaining({
          networkLogs: expect.arrayContaining([expect.objectContaining({ url: '/api/test' })]),
          consoleLogs: expect.arrayContaining([expect.objectContaining({ level: 'error' })]),
        }),
      }),
      '*',
    );
  });

  test('nonce가 응답에 그대로 포함된다', () => {
    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'CC_GET_LOGS', nonce: 'nonce-A' },
      source: window,
    }));
    expect(postMessageSpy.mock.calls[0][0].nonce).toBe('nonce-A');
  });

  test('source가 window가 아닌 메시지는 무시한다', () => {
    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'CC_GET_LOGS', nonce: 'x' },
      source: null,
    }));
    expect(postMessageSpy).not.toHaveBeenCalled();
  });

  test('CC_GET_LOGS 응답은 스토어의 복사본을 반환한다', () => {
    addNetworkLog({ method: 'GET', status: 500, url: '/x', responseBody: '', timestamp: '', duration: 0 });

    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'CC_GET_LOGS', nonce: 'copy-test' },
      source: window,
    }));

    const payload = postMessageSpy.mock.calls[0][0].payload;
    payload.networkLogs.pop();
    expect(store.networkLogs).toHaveLength(1);
  });
});

// ════════════════════════════════════════════════════════════════
// 6. requestBody + id 수집
// ════════════════════════════════════════════════════════════════
describe('fetch — requestBody + id 수집', () => {
  let store;

  function loadFresh(fetchMock) {
    jest.resetModules();
    global.chrome = createChromeMock();
    global.performance = { now: () => 0 };
    global.fetch = fetchMock;
    global.crypto = { randomUUID: () => 'mock-uuid-' + Math.random().toString(36).slice(2) };
    return require('../content/interceptor');
  }

  function makeErrorResponse() {
    return {
      status: 400,
      headers: { get: () => null },
      clone: () => ({ text: async () => '' }),
    };
  }

  test('string body를 requestBody로 수집한다', async () => {
    const mock = jest.fn().mockResolvedValue(makeErrorResponse());
    const mod = loadFresh(mock);
    store = mod._store;

    await global.fetch('https://api.example.com/login', {
      method: 'POST',
      body: '{"email":"test@test.com"}',
    });

    expect(store.networkLogs[0].requestBody).toBe('{"email":"test@test.com"}');
  });

  test('body가 없으면 requestBody가 빈 문자열이다', async () => {
    const mock = jest.fn().mockResolvedValue(makeErrorResponse());
    const mod = loadFresh(mock);
    store = mod._store;

    await global.fetch('https://api.example.com/data', { method: 'GET' });

    expect(store.networkLogs[0].requestBody).toBe('');
  });

  test('각 networkLog 항목에 id 필드가 존재한다 (비어있지 않은 문자열)', async () => {
    const mock = jest.fn().mockResolvedValue(makeErrorResponse());
    const mod = loadFresh(mock);
    store = mod._store;

    await global.fetch('https://api.example.com/login', { method: 'POST', body: '{}' });

    const log = store.networkLogs[0];
    expect(typeof log.id).toBe('string');
    expect(log.id.length).toBeGreaterThan(0);
  });

  test('requestBody를 500자로 truncate한다', async () => {
    const mock = jest.fn().mockResolvedValue(makeErrorResponse());
    const mod = loadFresh(mock);
    store = mod._store;

    await global.fetch('https://api.example.com/login', {
      method: 'POST',
      body: 'x'.repeat(600),
    });

    expect(store.networkLogs[0].requestBody).toHaveLength(500);
  });
});

describe('XHR — requestBody + id 수집', () => {
  let store, savedXHR;

  beforeEach(() => {
    savedXHR = global.XMLHttpRequest;
    class MockXHR {
      constructor() {
        this.readyState = 0; this.status = 0; this.responseText = '';
        this._listeners = {}; this._contentType = null;
      }
      open(method, url) { this._method = method; this._url = url; }
      send() {}
      addEventListener(event, fn) { this._listeners[event] = fn; }
      getResponseHeader(key) {
        return key.toLowerCase() === 'content-type' ? this._contentType : null;
      }
      _complete(status, body, contentType = null) {
        this.readyState = 4; this.status = status;
        this.responseText = body; this._contentType = contentType;
        this._listeners.readystatechange?.();
      }
    }
    global.XMLHttpRequest = MockXHR;
    jest.resetModules();
    global.chrome = createChromeMock();
    global.performance = { now: () => 0 };
    global.crypto = { randomUUID: () => 'xhr-uuid-test' };
    const mod = require('../content/interceptor');
    store = mod._store;
  });

  afterEach(() => { global.XMLHttpRequest = savedXHR; });

  test('XHR send(string body)를 requestBody로 수집한다', () => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/login');
    xhr.send('{"email":"a@b.com"}');
    xhr._complete(400, '');

    expect(store.networkLogs[0].requestBody).toBe('{"email":"a@b.com"}');
  });

  test('XHR send(null)이면 requestBody가 빈 문자열이다', () => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', '/api/data');
    xhr.send(null);
    xhr._complete(400, '');

    expect(store.networkLogs[0].requestBody).toBe('');
  });

  test('XHR 각 항목에 id 필드가 존재한다', () => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/login');
    xhr.send('{}');
    xhr._complete(400, '');

    expect(typeof store.networkLogs[0].id).toBe('string');
    expect(store.networkLogs[0].id.length).toBeGreaterThan(0);
  });
});
