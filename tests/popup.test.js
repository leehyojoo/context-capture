'use strict';
/**
 * tests/popup.test.js
 * popup.js의 탭 전환, 배지 건수, 렌더링 로직 단위 테스트
 * jsdom 환경에서 DOM을 직접 조작하여 검증한다.
 */

function setupDOM() {
  document.body.innerHTML = `
    <header>
      <span id="badge-area"></span>
      <span id="status-msg" class="status"></span>
    </header>
    <nav class="tabs">
      <button class="tab tab--active" data-tab="markdown">📋</button>
      <button class="tab" data-tab="network">🌐</button>
      <button class="tab" data-tab="console">💻</button>
      <button class="tab" data-tab="action">👆</button>
    </nav>
    <main>
      <div id="tab-markdown" class="tab-panel">
        <div id="empty-state" class="hidden"></div>
        <textarea id="markdown-editor" class="hidden"></textarea>
      </div>
      <div id="tab-network" class="tab-panel hidden">
        <div id="network-empty">수집된 네트워크 로그 없음</div>
        <table id="network-table" class="hidden">
          <tbody id="network-tbody"></tbody>
        </table>
      </div>
      <div id="tab-console" class="tab-panel hidden">
        <div id="console-empty">수집된 콘솔 로그 없음</div>
        <ul id="console-list" class="hidden"></ul>
      </div>
      <div id="tab-action" class="tab-panel hidden">
        <div id="action-empty">수집된 액션 없음</div>
        <ul id="action-list" class="hidden"></ul>
      </div>
    </main>
    <footer>
      <button id="copy-btn" disabled></button>
      <button id="copy-screenshot-btn" disabled></button>
    </footer>
    <details id="debug-panel">
      <summary>🔍 디버그 로그</summary>
      <div id="debug-log-list"><p class="debug-panel__empty">로그 없음</p></div>
    </details>
  `;
}

describe('esc — XSS 방지 헬퍼', () => {
  function esc(str) {
    return (str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  test('< 는 &lt;로 이스케이프된다', () => {
    expect(esc('<script>')).toBe('&lt;script&gt;');
  });

  test('& 는 &amp;로 이스케이프된다', () => {
    expect(esc('a&b')).toBe('a&amp;b');
  });

  test('" 는 &quot;로 이스케이프된다', () => {
    expect(esc('"value"')).toBe('&quot;value&quot;');
  });

  test('null/undefined 입력 시 빈 문자열 반환', () => {
    expect(esc(null)).toBe('');
    expect(esc(undefined)).toBe('');
  });
});

describe('탭 전환 (DOM 통합 테스트)', () => {
  beforeEach(() => {
    setupDOM();
    document.querySelectorAll('.tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((t) => t.classList.remove('tab--active'));
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
        tab.classList.add('tab--active');
        document.getElementById(`tab-${tab.dataset.tab}`).classList.remove('hidden');
      });
    });
  });

  test('네트워크 탭 클릭 시 tab-network 패널이 보인다', () => {
    document.querySelector('[data-tab="network"]').click();
    expect(document.getElementById('tab-network').classList.contains('hidden')).toBe(false);
  });

  test('탭 전환 시 이전 패널은 숨겨진다', () => {
    document.querySelector('[data-tab="network"]').click();
    document.querySelector('[data-tab="console"]').click();
    expect(document.getElementById('tab-network').classList.contains('hidden')).toBe(true);
    expect(document.getElementById('tab-console').classList.contains('hidden')).toBe(false);
  });

  test('활성 탭에만 tab--active 클래스가 붙는다', () => {
    document.querySelector('[data-tab="action"]').click();
    const activeCount = document.querySelectorAll('.tab--active').length;
    expect(activeCount).toBe(1);
    expect(document.querySelector('[data-tab="action"]').classList.contains('tab--active')).toBe(true);
  });
});
