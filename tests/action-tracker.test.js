'use strict';

function loadActionTracker() {
  jest.resetModules();
  return require('../content/action-tracker');
}

// ════════════════════════════════════════════════════════════════
// 1. 클릭 캡처
// ════════════════════════════════════════════════════════════════
describe('클릭 캡처', () => {
  let store;

  beforeAll(() => {
    const mod = loadActionTracker();
    store = mod._actionStore;
  });

  beforeEach(() => {
    store.actionLogs = [];
  });

  test('button 클릭 시 actionLogs에 추가된다', () => {
    const btn = document.createElement('button');
    btn.id = 'submit-btn';
    btn.textContent = '로그인';
    document.body.appendChild(btn);
    btn.click();
    document.body.removeChild(btn);

    expect(store.actionLogs).toHaveLength(1);
    expect(store.actionLogs[0]).toMatchObject({
      type: 'click',
      tag: 'button',
      id: 'submit-btn',
      label: '로그인',
    });
  });

  test('label은 최대 20자로 잘린다', () => {
    const btn = document.createElement('button');
    btn.textContent = '이 텍스트는 스무 글자가 넘는 긴 버튼 레이블입니다';
    document.body.appendChild(btn);
    btn.click();
    document.body.removeChild(btn);

    expect(store.actionLogs[0].label.length).toBeLessThanOrEqual(20);
  });

  test('timestamp가 ISO 8601 형식으로 기록된다', () => {
    const btn = document.createElement('button');
    document.body.appendChild(btn);
    btn.click();
    document.body.removeChild(btn);

    const ts = store.actionLogs[0].timestamp;
    expect(new Date(ts).toISOString()).toBe(ts);
  });

  test('11번째 클릭 시 가장 오래된 항목이 제거된다 (FIFO 10건)', () => {
    const btn = document.createElement('button');
    document.body.appendChild(btn);
    for (let i = 0; i < 11; i++) btn.click();
    document.body.removeChild(btn);

    expect(store.actionLogs).toHaveLength(10);
  });
});

// ════════════════════════════════════════════════════════════════
// 2. 폼 제출 캡처
// ════════════════════════════════════════════════════════════════
describe('폼 제출 캡처', () => {
  let store;

  beforeAll(() => {
    const mod = loadActionTracker();
    store = mod._actionStore;
  });

  beforeEach(() => {
    store.actionLogs = [];
  });

  test('form submit 시 actionLogs에 추가된다', () => {
    const form = document.createElement('form');
    form.id = 'login-form';
    form.action = '/api/login';
    document.body.appendChild(form);
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    document.body.removeChild(form);

    expect(store.actionLogs).toHaveLength(1);
    expect(store.actionLogs[0]).toMatchObject({
      type: 'submit',
      tag: 'form',
      id: 'login-form',
    });
  });

  test('form label에 form.action URL이 기록된다', () => {
    const form = document.createElement('form');
    form.action = '/api/submit';
    document.body.appendChild(form);
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    document.body.removeChild(form);

    expect(store.actionLogs[0].label).toContain('/api/submit');
  });
});

// ════════════════════════════════════════════════════════════════
// 3. CC_GET_ACTIONS window.message 처리
// ════════════════════════════════════════════════════════════════
describe('CC_GET_ACTIONS window.message 처리', () => {
  let store, postMessageSpy;

  beforeAll(() => {
    const mod = loadActionTracker();
    store = mod._actionStore;
  });

  beforeEach(() => {
    store.actionLogs = [];
    postMessageSpy = jest.spyOn(window, 'postMessage').mockImplementation(() => {});
  });

  afterEach(() => {
    postMessageSpy.mockRestore();
  });

  test('CC_GET_ACTIONS 수신 시 CC_ACTIONS_RESPONSE를 반환한다', () => {
    const btn = document.createElement('button');
    btn.textContent = 'Test';
    document.body.appendChild(btn);
    btn.click();
    document.body.removeChild(btn);

    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'CC_GET_ACTIONS', nonce: 'act-nonce-1' },
      source: window,
    }));

    expect(postMessageSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'CC_ACTIONS_RESPONSE',
        nonce: 'act-nonce-1',
        payload: expect.objectContaining({
          actionLogs: expect.arrayContaining([expect.objectContaining({ type: 'click' })]),
        }),
      }),
      '*',
    );
  });

  test('source가 window가 아닌 메시지는 무시한다', () => {
    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'CC_GET_ACTIONS', nonce: 'x' },
      source: null,
    }));
    expect(postMessageSpy).not.toHaveBeenCalled();
  });

  test('응답은 스토어의 복사본을 반환한다', () => {
    const btn = document.createElement('button');
    document.body.appendChild(btn);
    btn.click();
    document.body.removeChild(btn);

    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'CC_GET_ACTIONS', nonce: 'copy' },
      source: window,
    }));

    const payload = postMessageSpy.mock.calls[0][0].payload;
    payload.actionLogs.pop();
    expect(store.actionLogs).toHaveLength(1);
  });
});
