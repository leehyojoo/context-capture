'use strict';
/**
 * tests/markdown-builder.test.js
 * TDD: Red → Green
 * buildMarkdown({ metadata, networkLogs, consoleLogs, screenshotFailed }) 순수 함수 검증
 * Feature.md §5 표준 포맷 준수 여부 검증
 */

const { buildMarkdown } = require('../background/markdown-builder');

const BASE_METADATA = {
  url: 'https://example.com/dashboard',
  os: 'Windows',
  browser: 'Chrome/120.0.0.0',
  viewport: '1920x1080',
  timestamp: '2026-03-11 09:00:00',
};

const NET_ENTRY = {
  method: 'POST',
  status: 500,
  url: 'https://api.example.com/submit',
  responseBody: '{"error":"Internal Server Error"}',
  timestamp: '2026-03-11T09:00:00.000Z',
};

const CON_ENTRY = {
  level: 'error',
  message: 'Uncaught TypeError: Cannot read properties of null',
  timestamp: '2026-03-11T09:00:01.000Z',
};

const ACT_ENTRY = {
  type: 'click',
  tag: 'button',
  id: 'login-btn',
  label: '로그인',
  timestamp: '2026-03-11T09:00:02.000Z',
};

describe('buildMarkdown — 헤더 섹션', () => {
  test('## 🐞 [Bug Report] Context-Capture 제목이 포함된다', () => {
    const md = buildMarkdown({ metadata: BASE_METADATA, networkLogs: [], consoleLogs: [] });
    expect(md).toContain('## 🐞 [Bug Report] Context-Capture');
  });

  test('URL이 포함된다', () => {
    const md = buildMarkdown({ metadata: BASE_METADATA, networkLogs: [], consoleLogs: [] });
    expect(md).toContain('https://example.com/dashboard');
  });

  test('Env 라인에 OS, Browser, Viewport가 포함된다', () => {
    const md = buildMarkdown({ metadata: BASE_METADATA, networkLogs: [], consoleLogs: [] });
    expect(md).toContain('Windows');
    expect(md).toContain('Chrome/120.0.0.0');
    expect(md).toContain('1920x1080');
  });

  test('Time 라인에 timestamp가 포함된다', () => {
    const md = buildMarkdown({ metadata: BASE_METADATA, networkLogs: [], consoleLogs: [] });
    expect(md).toContain('2026-03-11 09:00:00');
  });
});

describe('buildMarkdown — 스크린샷 섹션', () => {
  test('### 📸 Screenshot 제목이 포함된다', () => {
    const md = buildMarkdown({ metadata: BASE_METADATA, networkLogs: [], consoleLogs: [] });
    expect(md).toContain('### 📸 Screenshot');
  });

  test('screenshotFailed=false(기본)이면 붙여넣기 안내 문구가 포함된다', () => {
    const md = buildMarkdown({ metadata: BASE_METADATA, networkLogs: [], consoleLogs: [] });
    expect(md).toContain('클립보드에서 직접 붙여넣');
  });

  test('screenshotFailed=true이면 캡처 실패 대체 문구가 포함된다', () => {
    const md = buildMarkdown({
      metadata: BASE_METADATA,
      networkLogs: [],
      consoleLogs: [],
      screenshotFailed: true,
    });
    expect(md).toContain('캡처 실패');
  });
});


describe('buildMarkdown — 반환값 타입', () => {
  test('문자열을 반환한다', () => {
    const md = buildMarkdown({ metadata: BASE_METADATA, networkLogs: [], consoleLogs: [] });
    expect(typeof md).toBe('string');
  });

  test('빈 로그로 호출해도 에러 없이 완성된 마크다운을 반환한다', () => {
    expect(() =>
      buildMarkdown({ metadata: BASE_METADATA, networkLogs: [], consoleLogs: [] })
    ).not.toThrow();
  });
});

describe('buildMarkdown — 타임라인 섹션', () => {
  test('### 🕐 이벤트 타임라인 제목이 포함된다', () => {
    const md = buildMarkdown({
      metadata: BASE_METADATA,
      networkLogs: [NET_ENTRY],
      consoleLogs: [CON_ENTRY],
      actionLogs: [ACT_ENTRY],
    });
    expect(md).toContain('### 🕐 이벤트 타임라인');
  });

  test('이벤트가 timestamp 오름차순으로 정렬된다', () => {
    const md = buildMarkdown({
      metadata: BASE_METADATA,
      networkLogs: [NET_ENTRY],   // 09:00:00
      consoleLogs: [CON_ENTRY],   // 09:00:01
      actionLogs: [ACT_ENTRY],    // 09:00:02
    });
    const netIdx = md.indexOf('POST');
    const conIdx = md.indexOf('Uncaught TypeError');
    const actIdx = md.indexOf('로그인');
    expect(netIdx).toBeLessThan(conIdx);
    expect(conIdx).toBeLessThan(actIdx);
  });

  test('네트워크 2xx 항목에 🌐 이모지가 사용된다', () => {
    const entry2xx = { ...NET_ENTRY, status: 200 };
    const md = buildMarkdown({ metadata: BASE_METADATA, networkLogs: [entry2xx], consoleLogs: [], actionLogs: [] });
    expect(md).toContain('🌐');
  });

  test('네트워크 4xx/5xx 항목에 ❌ 이모지가 사용된다', () => {
    const md = buildMarkdown({ metadata: BASE_METADATA, networkLogs: [NET_ENTRY], consoleLogs: [], actionLogs: [] });
    expect(md).toContain('❌');
  });

  test('콘솔 error 항목에 💻 이모지가 사용된다', () => {
    const md = buildMarkdown({ metadata: BASE_METADATA, networkLogs: [], consoleLogs: [CON_ENTRY], actionLogs: [] });
    expect(md).toContain('💻');
  });

  test('액션 click 항목에 👆 이모지가 사용된다', () => {
    const md = buildMarkdown({ metadata: BASE_METADATA, networkLogs: [], consoleLogs: [], actionLogs: [ACT_ENTRY] });
    expect(md).toContain('👆');
  });

  test('label의 파이프 문자가 공백으로 치환된다', () => {
    const entry = { ...ACT_ENTRY, label: '버튼|이름' };
    const md = buildMarkdown({ metadata: BASE_METADATA, networkLogs: [], consoleLogs: [], actionLogs: [entry] });
    expect(md).not.toContain('버튼|이름');
    expect(md).toContain('버튼 이름');
  });

  test('이벤트가 없으면 "이벤트 없음" 문구가 포함된다', () => {
    const md = buildMarkdown({ metadata: BASE_METADATA, networkLogs: [], consoleLogs: [], actionLogs: [] });
    expect(md).toContain('이벤트 없음');
  });
});
