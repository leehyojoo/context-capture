'use strict';
/**
 * background/metadata-collector.js
 * 역할: 환경 메타데이터(OS, Browser, Viewport, URL, Timestamp) 수집
 *
 * collectMetadata(tab, { userAgent }) 형태로 호출
 *   - 두 번째 인자로 UA를 주입하면 테스트에서 navigator 없이 검증 가능
 *   - 브라우저 실행 시에는 인자 생략 → navigator.userAgent 자동 사용
 */

// ── OS 파싱 ───────────────────────────────────────────────────────
const OS_PATTERNS = [
  { re: /windows/i,   label: 'Windows' },
  { re: /macintosh/i, label: 'macOS'   },
  { re: /linux/i,     label: 'Linux'   },
];

function parseOs(ua) {
  for (const { re, label } of OS_PATTERNS) {
    if (re.test(ua)) return label;
  }
  return 'Unknown';
}

// ── Browser 버전 파싱 ─────────────────────────────────────────────
function parseBrowser(ua) {
  // Chrome/xxx.x.x.x (Edge/OPR 이전 항목이어야 하므로 역순 탐색 불필요)
  const m = ua.match(/Chrome\/([\d.]+)/);
  return m ? `Chrome/${m[1]}` : 'Unknown';
}

// ── 공개 API ──────────────────────────────────────────────────────

/**
 * @param {{ url: string, width?: number, height?: number }} tab
 * @param {{ userAgent?: string }} [opts]
 * @returns {{ url, os, browser, viewport, timestamp }}
 */
function collectMetadata(tab, opts = {}) {
  const ua = opts.userAgent ||
    (typeof navigator !== 'undefined' ? navigator.userAgent : '');

  return {
    url:       tab.url || '',
    os:        parseOs(ua),
    browser:   parseBrowser(ua),
    viewport:  `${tab.width || 0}x${tab.height || 0}`,
    timestamp: new Date().toISOString(),
  };
}

const _metadataCollectorExports = { collectMetadata };
if (typeof module !== 'undefined') {
  module.exports = _metadataCollectorExports;
} else {
  self.MetadataCollector = _metadataCollectorExports;
}
