'use strict';
/**
 * background/markdown-builder.js
 * 역할: 수집된 로그 데이터를 타임라인 형식의 마크다운으로 조립 (순수 함수)
 *
 * 의존성: 없음 (순수 함수 모듈)
 * 내보내기: buildMarkdown({ metadata, networkLogs, consoleLogs, actionLogs, screenshotFailed })
 */

function extractPath(url) {
  try { return new URL(url).pathname; } catch (_) { return url; }
}

/** 마크다운 테이블 셀의 파이프·줄바꿈 문자를 공백으로 치환 */
function sanitizeCell(str) {
  return (str || '').replace(/[|\r\n]/g, ' ');
}

/** ISO 8601 → HH:mm:ss */
function toTimeStr(isoStr) {
  try { return new Date(isoStr).toTimeString().slice(0, 8); } catch (_) { return isoStr || ''; }
}

/** 세 로그 배열을 timestamp 기준 오름차순으로 통합 */
function mergeTimeline(networkLogs, consoleLogs, actionLogs) {
  const events = [];
  (networkLogs || []).forEach((e) => events.push({ _type: 'network', _ts: e.timestamp, ...e }));
  (consoleLogs || []).forEach((e) => events.push({ _type: 'console', _ts: e.timestamp, ...e }));
  (actionLogs  || []).forEach((e) => events.push({ _type: 'action',  _ts: e.timestamp, ...e }));
  events.sort((a, b) => (a._ts || '').localeCompare(b._ts || ''));
  return events;
}

function eventToRow(e) {
  const time = toTimeStr(e._ts);
  if (e._type === 'network') {
    const icon = e.status >= 400 ? '❌' : '🌐';
    const label = `${e.method} ${e.status} | ${extractPath(e.url)} (${e.duration ?? '?'}ms)`;
    return `| ${time} | ${icon} 네트워크 | ${sanitizeCell(label)} |`;
  }
  if (e._type === 'console') {
    const icon = e.level === 'error' ? '💻' : '⚠️';
    return `| ${time} | ${icon} 콘솔 | ${sanitizeCell(e.message)} |`;
  }
  const icon = e.type === 'submit' ? '📤' : '👆';
  const tagDisplay = e.className ? `${e.tag}.${e.className}` : e.tag;
  const label = e.type === 'submit'
    ? `[form] ${sanitizeCell(e.label)}`
    : `[${tagDisplay}] ${sanitizeCell(e.label)}`;
  return `| ${time} | ${icon} 액션 | ${label} |`;
}

function buildMarkdown({ metadata, networkLogs, consoleLogs, actionLogs = [], screenshotFailed = false }) {
  const { url, os, browser, viewport, timestamp } = metadata;

  const header = [
    '## 🐞 [Bug Report] Context-Capture',
    `- **URL:** ${url}`,
    `- **Env:** ${os} / ${browser} / ${viewport}`,
    `- **Time:** ${timestamp}`,
  ].join('\n');

  const screenshotNote = screenshotFailed
    ? '> 스크린샷 캡처 실패 — 권한 문제로 이미지를 가져올 수 없습니다.'
    : '> (이미지는 클립보드에서 직접 붙여넣으세요. *익스텐션에서 별도 복사 유도*)';
  const screenshotSection = ['### 📸 Screenshot', screenshotNote].join('\n');

  const events = mergeTimeline(networkLogs, consoleLogs, actionLogs);
  let timelineSection = '### 🕐 이벤트 타임라인\n';
  if (events.length === 0) {
    timelineSection += '> 이벤트 없음';
  } else {
    const tableHeader = '| 시각 | 종류 | 내용 |\n|------|------|------|';
    const rows = events.map(eventToRow).join('\n');
    timelineSection += tableHeader + '\n' + rows;
  }

  return [header, screenshotSection, timelineSection].join('\n\n');
}

const _markdownBuilderExports = { buildMarkdown };
if (typeof module !== 'undefined') {
  module.exports = _markdownBuilderExports;
} else {
  self.MarkdownBuilder = _markdownBuilderExports;
}
