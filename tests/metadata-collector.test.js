'use strict';
/**
 * tests/metadata-collector.test.js
 * TDD: Red → Green
 * collectMetadata(tab, { userAgent }) 순수 함수 검증
 */

const { collectMetadata } = require('../background/metadata-collector');

const WINDOWS_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const MAC_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36';
const LINUX_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/118.0.0.0 Safari/537.36';

const makeTab = (overrides = {}) => ({
  url: 'https://example.com/path',
  width: 1920,
  height: 1080,
  ...overrides,
});

describe('collectMetadata — os 파싱', () => {
  test('Windows UA → os: "Windows"', () => {
    const { os } = collectMetadata(makeTab(), { userAgent: WINDOWS_UA });
    expect(os).toBe('Windows');
  });

  test('macOS UA → os: "macOS"', () => {
    const { os } = collectMetadata(makeTab(), { userAgent: MAC_UA });
    expect(os).toBe('macOS');
  });

  test('Linux UA → os: "Linux"', () => {
    const { os } = collectMetadata(makeTab(), { userAgent: LINUX_UA });
    expect(os).toBe('Linux');
  });

  test('알 수 없는 UA → os: "Unknown"', () => {
    const { os } = collectMetadata(makeTab(), { userAgent: 'SomeBotUA/1.0' });
    expect(os).toBe('Unknown');
  });
});

describe('collectMetadata — browser 파싱', () => {
  test('Chrome/120 UA → browser: "Chrome/120.0.0.0"', () => {
    const { browser } = collectMetadata(makeTab(), { userAgent: WINDOWS_UA });
    expect(browser).toBe('Chrome/120.0.0.0');
  });

  test('Chrome/119 UA → browser: "Chrome/119.0.0.0"', () => {
    const { browser } = collectMetadata(makeTab(), { userAgent: MAC_UA });
    expect(browser).toBe('Chrome/119.0.0.0');
  });
});

describe('collectMetadata — viewport 포맷', () => {
  test('tab.width x tab.height → "1920x1080"', () => {
    const { viewport } = collectMetadata(makeTab({ width: 1920, height: 1080 }), { userAgent: WINDOWS_UA });
    expect(viewport).toBe('1920x1080');
  });

  test('"1280x800" 포맷도 정상 처리', () => {
    const { viewport } = collectMetadata(makeTab({ width: 1280, height: 800 }), { userAgent: WINDOWS_UA });
    expect(viewport).toBe('1280x800');
  });
});

describe('collectMetadata — 기타 필드', () => {
  test('url은 tab.url 값을 그대로 반환한다', () => {
    const { url } = collectMetadata(makeTab({ url: 'https://test.com/page' }), { userAgent: WINDOWS_UA });
    expect(url).toBe('https://test.com/page');
  });

  test('timestamp는 ISO 8601 형식이다', () => {
    const { timestamp } = collectMetadata(makeTab(), { userAgent: WINDOWS_UA });
    expect(new Date(timestamp).toISOString()).toBe(timestamp);
  });

  test('반환 객체는 url, os, browser, viewport, timestamp 키를 포함한다', () => {
    const result = collectMetadata(makeTab(), { userAgent: WINDOWS_UA });
    expect(result).toMatchObject({
      url: expect.any(String),
      os: expect.any(String),
      browser: expect.any(String),
      viewport: expect.any(String),
      timestamp: expect.any(String),
    });
  });
});
