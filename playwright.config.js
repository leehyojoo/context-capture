// playwright.config.js
// Chrome Extension E2E 테스트 설정

const { defineConfig, devices } = require('@playwright/test');
const path = require('path');

const EXTENSION_PATH = path.resolve(__dirname);

module.exports = defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],

  use: {
    // headless: false 필수 — Extension은 headless 모드 미지원
    headless: false,
    viewport: { width: 1280, height: 800 },
  },

  projects: [
    {
      name: 'chromium-extension',
      use: {
        ...devices['Desktop Chrome'],
        // launchOptions로 Extension 로드
        launchOptions: {
          args: [
            `--disable-extensions-except=${EXTENSION_PATH}`,
            `--load-extension=${EXTENSION_PATH}`,
            '--no-sandbox',
          ],
          headless: false,
        },
      },
    },
  ],
});
