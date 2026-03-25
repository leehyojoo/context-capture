'use strict';
/**
 * background/service-worker.js
 * 역할: 전체 캡처 파이프라인 오케스트레이터
 *
 * 실행 흐름:
 *   Alt+Shift+B
 *   → onCommand('_execute_capture')
 *   → captureVisibleTab (스크린샷)
 *   → sendMessage GET_LOGS (네트워크/콘솔 로그)
 *   → maskSensitiveData
 *   → collectMetadata
 *   → buildMarkdown
 *   → chrome.storage.session.set
 *   → chrome.action.openPopup
 *
 * 주의 (MV3):
 *   - Service Worker는 idle 후 종료됨 → SW에 상태 저장 금지
 *   - 로그는 Content Script 메모리에만 보관 (탭 새로고침 시 초기화)
 */

// ── 의존 모듈 로드 ─────────────────────────────────────────────────
// classic service worker(비-module)에서는 importScripts()로 의존 모듈 로드
// 각 모듈은 self.Masker / self.MarkdownBuilder / self.MetadataCollector 에 노출됨
importScripts(
  './masker.js',
  './markdown-builder.js',
  './metadata-collector.js',
);

// ── 디버그 로그 수집기 ────────────────────────────────────────────
// 파이프라인 실행 시 단계별 성공/실패를 기록하여 팝업에 노출

/**
 * @typedef {{ level: 'info'|'warn'|'error', step: string, message: string, timestamp: string }} DebugEntry
 */

/**
 * 디버그 항목을 생성하고 콘솔에도 출력한다.
 * @param {'info'|'warn'|'error'} level
 * @param {string} step  - 파이프라인 단계명
 * @param {string} message
 * @returns {DebugEntry}
 */
function _dbg(level, step, message) {
  const entry = { level, step, message, timestamp: new Date().toISOString() };
  const prefix = `[CC:${step}]`;
  if (level === 'error') console.error(prefix, message);
  else if (level === 'warn')  console.warn(prefix, message);
  else                         console.log(prefix, message);
  return entry;
}

// ── 헬퍼 ─────────────────────────────────────────────────────────

/**
 * 활성 탭을 가져온다.
 * @returns {Promise<chrome.tabs.Tab|null>}
 */
async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

/**
 * 스크린샷을 캡처한다. 실패 시 null 반환 (graceful).
 * @param {number} windowId
 * @param {DebugEntry[]} debugLogs
 * @returns {Promise<string|null>}
 */
async function captureScreenshot(windowId, debugLogs) {
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    debugLogs.push(_dbg('info', 'SCREENSHOT', '✅ 스크린샷 캡처 성공'));
    return dataUrl;
  } catch (err) {
    debugLogs.push(_dbg('warn', 'SCREENSHOT', `⚠️ 캡처 실패: ${err.message}`));
    return null;
  }
}

/**
 * Content Script에 GET_LOGS 메시지를 전송하고 로그를 받는다.
 *
 * ⚠️ 알려진 제약: interceptor.js는 world:"MAIN"으로 실행되어 chrome.runtime API에
 *    접근할 수 없습니다. chrome.tabs.sendMessage는 ISOLATED 세계로 전달되므로
 *    MAIN 세계의 리스너는 메시지를 수신하지 못합니다.
 *    → 응답이 없으면 이 에러가 debugLogs에 기록됩니다.
 *
 * @param {number} tabId
 * @param {DebugEntry[]} debugLogs
 * @returns {Promise<{ networkLogs: object[], consoleLogs: object[], actionLogs: object[] }>}
 */
/**
 * Content Script에서 로그를 수신한다.
 * sendMessage 실패 시 스크립트를 동적 주입 후 재시도한다.
 * (Extension 설치/갱신 이전에 열린 탭 대응)
 */
async function getLogs(tabId, debugLogs) {
  debugLogs.push(_dbg('info', 'GET_LOGS', `탭 ID ${tabId} 에 GET_LOGS 전송 시작`));

  async function trySendMessage() {
    const response = await chrome.tabs.sendMessage(tabId, { type: 'GET_LOGS' });
    if (!response) {
      debugLogs.push(_dbg('warn', 'GET_LOGS', '⚠️ 응답이 null/undefined'));
      return { networkLogs: [], consoleLogs: [], actionLogs: [] };
    }
    const netCount = (response.networkLogs || []).length;
    const conCount = (response.consoleLogs || []).length;
    const actCount = (response.actionLogs  || []).length;
    debugLogs.push(_dbg('info', 'GET_LOGS',
      `✅ 응답 수신 완료 — 네트워크: ${netCount}건, 콘솔: ${conCount}건, 액션: ${actCount}건`));
    return response;
  }

  try {
    return await trySendMessage();
  } catch (firstErr) {
    // CS 미주입(Extension 설치/갱신 전 탭) → 동적 주입 후 재시도
    debugLogs.push(_dbg('warn', 'GET_LOGS', `⚠️ CS 미응답 — 동적 주입 시도: "${firstErr.message}"`));
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['content/interceptor.js'],
        world: 'MAIN',
      });
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['content/action-tracker.js'],
        world: 'MAIN',
      });
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['content/bridge.js'],
        world: 'ISOLATED',
      });
      debugLogs.push(_dbg('info', 'GET_LOGS', '✅ 동적 주입 완료 — 재시도'));
      return await trySendMessage();
    } catch (injectErr) {
      debugLogs.push(_dbg('error', 'GET_LOGS', `❌ 주입/재시도 실패: "${injectErr.message}"`));
      return { networkLogs: [], consoleLogs: [], actionLogs: [] };
    }
  }
}

// ── 메인 캡처 파이프라인 ──────────────────────────────────────────

async function runCapturePipeline() {
  /** @type {DebugEntry[]} */
  const debugLogs = [];
  debugLogs.push(_dbg('info', 'PIPELINE', '▶ 캡처 파이프라인 시작'));

  // 1. 활성 탭 확인
  const tab = await getActiveTab();
  if (!tab) {
    debugLogs.push(_dbg('error', 'PIPELINE', '❌ 활성 탭을 찾을 수 없음 — 파이프라인 중단'));
    await chrome.storage.session.set({ debugLogs });
    return;
  }
  debugLogs.push(_dbg('info', 'ACTIVE_TAB', `✅ 탭 확인 — id:${tab.id} url:${tab.url}`));

  // 2. 스크린샷 캡처 (실패해도 나머지 파이프라인 계속)
  const screenshot = await captureScreenshot(tab.windowId, debugLogs);
  const screenshotFailed = screenshot === null;

  // 3. Content Script로부터 로그 수신
  const { networkLogs, consoleLogs, actionLogs } = await getLogs(tab.id, debugLogs);

  // 4. 민감 정보 마스킹 (Background SW에서만 수행)
  // rawNetworkLogs: 마스킹 전 원본 — popup cURL 기능 전용, buildMarkdown()에 절대 전달하지 않음
  const rawNetworkLogs    = networkLogs.map((e) => ({ ...e }));
  const maskedNetworkLogs = self.Masker.maskNetworkLogs(networkLogs);
  const maskedConsoleLogs = self.Masker.maskConsoleLogs(consoleLogs);
  const maskedActionLogs  = self.Masker.maskActionLogs(actionLogs);
  debugLogs.push(_dbg('info', 'MASKER',
    `✅ 마스킹 완료 — 네트워크: ${maskedNetworkLogs.length}건, 액션: ${maskedActionLogs.length}건`));

  // 5. 환경 메타데이터 수집
  const metadata = self.MetadataCollector.collectMetadata(tab, {
    userAgent: navigator.userAgent,
  });
  debugLogs.push(_dbg('info', 'METADATA', `✅ 메타데이터 수집 완료 — ${metadata.url}`));

  // 6. 마크다운 조립
  const markdown = self.MarkdownBuilder.buildMarkdown({
    metadata,
    networkLogs: maskedNetworkLogs,
    consoleLogs: maskedConsoleLogs,
    actionLogs:  maskedActionLogs,
    screenshotFailed,
  });
  debugLogs.push(_dbg('info', 'MARKDOWN', `✅ 마크다운 조립 완료 — ${markdown.length}자`));

  // 7. session storage에 저장 (Popup이 읽을 데이터)
  await new Promise((resolve) => {
    chrome.storage.session.set({
      captureData: {
        markdown,
        screenshot:   screenshot || '',
        timestamp:    metadata.timestamp,
        networkLogs:  maskedNetworkLogs,
        consoleLogs:  maskedConsoleLogs,
        actionLogs:   maskedActionLogs,
      },
      rawNetworkLogs,
      debugLogs,
    }, () => {
      if (chrome.runtime.lastError) {
        debugLogs.push(_dbg('warn', 'SESSION_STORE',
          'rawNetworkLogs 저장 실패: ' + chrome.runtime.lastError.message));
      }
      resolve();
    });
  });
  debugLogs.push(_dbg('info', 'STORAGE', '✅ session storage 저장 완료'));

  // 8. 팝업 열기
  //    commands 이벤트는 사용자 제스처 컨텍스트이므로 openPopup() 호출 가능
  try {
    await chrome.action.openPopup();
  } catch (err) {
    // openPopup()은 일부 환경에서 제한될 수 있음 (graceful)
    console.warn('[CC:POPUP] openPopup 실패 (직접 아이콘 클릭으로 열어주세요):', err.message);
  }
}

// ── 이벤트 리스너 등록 ────────────────────────────────────────────

chrome.commands.onCommand.addListener((command) => {
  if (command === 'capture') {
    runCapturePipeline().catch((err) => {
      console.error('[CC:PIPELINE] 파이프라인 예외:', err);
    });
  }
});
