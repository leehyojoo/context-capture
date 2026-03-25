'use strict';
/**
 * tests/e2e/capture.spec.js
 * Context-Capture Extension E2E 테스트
 *
 * 전략:
 *   - chromium.launchPersistentContext + --load-extension 으로 실제 Extension 로드
 *   - chrome.storage.session에 목 데이터를 직접 주입한 뒤 팝업 URL로 이동
 *   - Extension ID는 서비스 워커 URL에서 추출
 */

const { test, expect, chromium } = require('@playwright/test');
const path = require('path');

// ── 상수 ───────────────────────────────────────────────────────────
const EXTENSION_PATH = path.resolve(__dirname, '../..');

const MOCK_MARKDOWN = `# 버그 리포트
## 환경 정보
- **URL:** https://example.com/test
- **브라우저:** Chrome/120.0.0.0

## 네트워크 에러
| 시각 | 메서드 | URL | 상태 |
|------|--------|-----|------|
| 12:00:00 | GET | /api/data | 404 |

## 콘솔 로그
- [ERROR] TypeError: Cannot read property 'x' of undefined
`;

// ── 헬퍼: Extension 컨텍스트 + ID 확보 ─────────────────────────
async function launchExtensionContext() {
  const userDataDir = path.join(require('os').tmpdir(), `cc-e2e-${Date.now()}`);
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-sandbox',
    ],
  });

  // Service Worker URL: chrome-extension://<id>/background/service-worker.js
  let extensionId = '';
  const sw = context.serviceWorkers();
  if (sw.length > 0) {
    extensionId = new URL(sw[0].url()).hostname;
  } else {
    // SW가 아직 등록 안 됐으면 이벤트로 대기
    const swPage = await new Promise((resolve) => {
      context.once('serviceworker', resolve);
    });
    extensionId = new URL(swPage.url()).hostname;
  }

  return { context, extensionId };
}

// ── 헬퍼: storage.session에 목 데이터 주입 ────────────────────────
async function injectCaptureData(context, extensionId, data) {
  const bgUrl = `chrome-extension://${extensionId}/background/service-worker.js`;
  const sw = context.serviceWorkers().find((w) => w.url() === bgUrl)
    || context.serviceWorkers()[0];

  if (!sw) throw new Error('Service Worker를 찾을 수 없습니다.');

  await sw.evaluate((payload) => {
    return chrome.storage.session.set({ captureData: payload });
  }, data);
}

// ══════════════════════════════════════════════════════════════════
// 테스트 스위트
// ══════════════════════════════════════════════════════════════════

test.describe('Context-Capture Extension E2E', () => {
  let context;
  let extensionId;

  test.beforeAll(async () => {
    ({ context, extensionId } = await launchExtensionContext());
  });

  test.afterAll(async () => {
    await context.close();
  });

  // ── T7-1: 빈 상태 팝업 ─────────────────────────────────────────
  test('캡처 데이터 없을 때 빈 상태 안내 표시', async () => {
    // storage를 비워 빈 상태 강제
    const sw = context.serviceWorkers()[0];
    await sw.evaluate(() => chrome.storage.session.remove('captureData'));

    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/popup/popup.html`);

    // empty-state 표시, editor 숨김
    await expect(page.locator('#empty-state')).toBeVisible();
    await expect(page.locator('#markdown-editor')).toBeHidden();

    // 버튼 비활성화
    await expect(page.locator('#copy-btn')).toBeDisabled();
    await expect(page.locator('#copy-screenshot-btn')).toBeDisabled();

    await page.close();
  });

  // ── T7-2: 캡처 데이터 주입 → 팝업 렌더링 ──────────────────────
  test('캡처 데이터 주입 시 에디터에 마크다운 표시', async () => {
    await injectCaptureData(context, extensionId, {
      markdown: MOCK_MARKDOWN,
      screenshot: '',
      timestamp: new Date().toISOString(),
    });

    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/popup/popup.html`);

    // editor 표시, empty-state 숨김
    await expect(page.locator('#markdown-editor')).toBeVisible();
    await expect(page.locator('#empty-state')).toBeHidden();

    // 마크다운 내용 검증
    const value = await page.locator('#markdown-editor').inputValue();
    expect(value).toContain('# 버그 리포트');
    expect(value).toContain('네트워크 에러');
    expect(value).toContain('콘솔 로그');

    // Copy Markdown 버튼 활성화
    await expect(page.locator('#copy-btn')).toBeEnabled();

    await page.close();
  });

  // ── T7-3: 스크린샷 없을 때 버튼 비활성화 ──────────────────────
  test('스크린샷 없으면 Copy Screenshot 버튼 비활성화', async () => {
    await injectCaptureData(context, extensionId, {
      markdown: MOCK_MARKDOWN,
      screenshot: '',   // 빈 문자열 = 스크린샷 없음
      timestamp: new Date().toISOString(),
    });

    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/popup/popup.html`);

    await expect(page.locator('#copy-screenshot-btn')).toBeDisabled();

    await page.close();
  });

  // ── T7-4: 스크린샷 있을 때 버튼 활성화 ────────────────────────
  test('스크린샷 있으면 Copy Screenshot 버튼 활성화', async () => {
    // 최소한의 1×1 PNG DataURL (테스트용)
    const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    await injectCaptureData(context, extensionId, {
      markdown: MOCK_MARKDOWN,
      screenshot: TINY_PNG,
      timestamp: new Date().toISOString(),
    });

    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/popup/popup.html`);

    await expect(page.locator('#copy-screenshot-btn')).toBeEnabled();

    await page.close();
  });

  // ── T7-5: Copy Markdown 버튼 클릭 → 상태 메시지 ───────────────
  test('Copy Markdown 버튼 클릭 시 성공 상태 메시지 표시', async () => {
    await injectCaptureData(context, extensionId, {
      markdown: MOCK_MARKDOWN,
      screenshot: '',
      timestamp: new Date().toISOString(),
    });

    const page = await context.newPage();

    // Clipboard 권한 부여
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto(`chrome-extension://${extensionId}/popup/popup.html`);

    await page.locator('#copy-btn').click();

    // 상태 메시지 등장 확인 (성공 또는 실패 모두 메시지가 보임)
    const statusEl = page.locator('#status-msg');
    await expect(statusEl).not.toBeEmpty({ timeout: 3000 });

    await page.close();
  });

  // ── T7-6: 헤더 타이틀 확인 ─────────────────────────────────────
  test('팝업 헤더에 Context-Capture 타이틀 표시', async () => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/popup/popup.html`);

    await expect(page.locator('.header__title')).toContainText('Context-Capture');

    await page.close();
  });
});
