'use strict';
/**
 * tests/bridge.test.js
 * bridge.js — ISOLATED world 브릿지 단위 테스트
 *
 * bridge.js는 chrome.runtime.onMessage + window.postMessage를 사용한다.
 * Jest 환경에서 두 API를 모두 모킹하여 테스트한다.
 */

function loadBridge(onMessageRef) {
  jest.resetModules();

  Object.defineProperty(globalThis, 'crypto', {
    value: { randomUUID: jest.fn().mockReturnValueOnce('uuid-A').mockReturnValueOnce('uuid-B') },
    configurable: true,
    writable: true,
  });

  global.chrome = {
    runtime: {
      onMessage: {
        addListener: jest.fn((fn) => {
          if (onMessageRef) onMessageRef.current = fn;
        }),
      },
    },
  };

  require('../content/bridge');
}

describe('bridge.js — chrome.runtime.onMessage 등록', () => {
  test('addListener가 1회 호출된다', () => {
    const ref = { current: null };
    loadBridge(ref);
    expect(global.chrome.runtime.onMessage.addListener).toHaveBeenCalledTimes(1);
    expect(ref.current).toBeInstanceOf(Function);
  });
});

describe('bridge.js — CC_GET_LOGS + CC_GET_ACTIONS 병렬 요청', () => {
  let listener, postMessageSpy;

  beforeEach(() => {
    const ref = { current: null };
    loadBridge(ref);
    listener = ref.current;
    postMessageSpy = jest.spyOn(window, 'postMessage').mockImplementation(() => {});
  });

  afterEach(() => {
    postMessageSpy.mockRestore();
  });

  test('GET_LOGS 수신 시 CC_GET_LOGS와 CC_GET_ACTIONS 두 postMessage를 전송한다', () => {
    const sendResponse = jest.fn();
    listener({ type: 'GET_LOGS' }, {}, sendResponse);

    expect(postMessageSpy).toHaveBeenCalledTimes(2);
    const types = postMessageSpy.mock.calls.map((c) => c[0].type);
    expect(types).toContain('CC_GET_LOGS');
    expect(types).toContain('CC_GET_ACTIONS');
  });

  test('두 응답을 수신하면 networkLogs, consoleLogs, actionLogs를 합산하여 sendResponse를 호출한다', async () => {
    const sendResponse = jest.fn();
    listener({ type: 'GET_LOGS' }, {}, sendResponse);

    // nonce 추출
    const logCall    = postMessageSpy.mock.calls.find((c) => c[0].type === 'CC_GET_LOGS');
    const actionCall = postMessageSpy.mock.calls.find((c) => c[0].type === 'CC_GET_ACTIONS');

    // MAIN world 응답 시뮬레이션
    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'CC_LOGS_RESPONSE', nonce: logCall[0].nonce, payload: { networkLogs: [{ url: '/api' }], consoleLogs: [{ level: 'error' }] } },
      source: window,
    }));
    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'CC_ACTIONS_RESPONSE', nonce: actionCall[0].nonce, payload: { actionLogs: [{ type: 'click' }] } },
      source: window,
    }));

    // Promise 해소 대기
    await new Promise((r) => setTimeout(r, 0));

    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        networkLogs: expect.arrayContaining([expect.objectContaining({ url: '/api' })]),
        consoleLogs: expect.arrayContaining([expect.objectContaining({ level: 'error' })]),
        actionLogs:  expect.arrayContaining([expect.objectContaining({ type: 'click' })]),
      }),
    );
  });

  test('타임아웃 시 해당 배열을 빈 배열로 graceful 처리한다', async () => {
    jest.useFakeTimers();

    const sendResponse = jest.fn();
    listener({ type: 'GET_LOGS' }, {}, sendResponse);

    // CC_GET_LOGS만 응답, CC_GET_ACTIONS는 응답 없음
    const logCall = postMessageSpy.mock.calls.find((c) => c[0].type === 'CC_GET_LOGS');
    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'CC_LOGS_RESPONSE', nonce: logCall[0].nonce, payload: { networkLogs: [], consoleLogs: [] } },
      source: window,
    }));

    // 2000ms 타임아웃 경과
    jest.advanceTimersByTime(2001);
    await Promise.resolve();

    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ actionLogs: [] }),
    );

    jest.useRealTimers();
  });

  test('GET_LOGS 이외 메시지 타입은 처리하지 않고 false를 반환한다', () => {
    const result = listener({ type: 'OTHER' }, {}, jest.fn());
    expect(result).toBe(false);
  });
});
