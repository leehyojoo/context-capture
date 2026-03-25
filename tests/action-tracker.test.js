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

  test('aria-label이 있으면 label로 우선 사용된다', () => {
    const btn = document.createElement('button');
    btn.setAttribute('aria-label', '닫기');
    btn.textContent = '×';
    document.body.appendChild(btn);
    btn.click();
    document.body.removeChild(btn);

    expect(store.actionLogs[0].label).toBe('닫기');
  });

  test('aria-label 없으면 title 속성을 사용한다', () => {
    const btn = document.createElement('button');
    btn.setAttribute('title', '메뉴 열기');
    document.body.appendChild(btn);
    btn.click();
    document.body.removeChild(btn);

    expect(store.actionLogs[0].label).toBe('메뉴 열기');
  });

  test('label[for] 연결된 input은 label 텍스트를 사용한다', () => {
    const label = document.createElement('label');
    label.setAttribute('for', 'username');
    label.textContent = '사용자명';
    const input = document.createElement('input');
    input.id = 'username';
    input.setAttribute('placeholder', '이메일 입력');
    document.body.appendChild(label);
    document.body.appendChild(input);
    input.click();
    document.body.removeChild(label);
    document.body.removeChild(input);

    expect(store.actionLogs[0].label).toBe('사용자명');
  });

  test('label[for] 없으면 placeholder를 사용한다', () => {
    const input = document.createElement('input');
    input.setAttribute('placeholder', '이메일 입력');
    document.body.appendChild(input);
    input.click();
    document.body.removeChild(input);

    expect(store.actionLogs[0].label).toBe('이메일 입력');
  });

  test('className이 있으면 첫 번째 클래스가 기록된다', () => {
    const div = document.createElement('div');
    div.className = 'modal__close btn--icon';
    document.body.appendChild(div);
    div.click();
    document.body.removeChild(div);

    expect(store.actionLogs[0].className).toBe('modal__close');
  });

  test('className이 없으면 빈 문자열이 기록된다', () => {
    const btn = document.createElement('button');
    document.body.appendChild(btn);
    btn.click();
    document.body.removeChild(btn);

    expect(store.actionLogs[0].className).toBe('');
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
