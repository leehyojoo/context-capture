/**
 * generate-icons.js
 * 실행: node generate-icons.js
 * Node.js 내장 모듈만 사용하여 Context-Capture 아이콘 PNG 생성
 */

const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

const SIZES = [16, 32, 48, 128];

/**
 * 4바이트 unsigned int를 Big-Endian Buffer로 변환
 */
function uint32BE(value) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(value, 0);
  return buf;
}

/**
 * PNG 청크 생성 (length + type + data + CRC)
 */
function makePngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const dataBuffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const crcData = Buffer.concat([typeBuffer, dataBuffer]);
  const crc = crc32(crcData);
  return Buffer.concat([uint32BE(dataBuffer.length), typeBuffer, dataBuffer, uint32BE(crc)]);
}

/**
 * CRC-32 구현 (PNG 표준)
 */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * 단색 원형 아이콘 PNG 생성
 * 배경: #1E3A8A (남색), 텍스트 없이 단색으로 생성 (SVG 없음)
 */
function createSolidPng(size, r, g, b) {
  const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  // IHDR: width, height, bit depth, color type (2=RGB), ...
  const ihdrData = Buffer.concat([
    uint32BE(size),  // width
    uint32BE(size),  // height
    Buffer.from([8, 2, 0, 0, 0]),  // 8-bit RGB, no interlace
  ]);
  const ihdr = makePngChunk('IHDR', ihdrData);

  // 이미지 데이터: 각 행 앞에 filter byte(0) + RGB 픽셀
  const rowSize = 1 + size * 3;  // filter(1) + RGB*width
  const rawData = Buffer.alloc(size * rowSize, 0);

  for (let y = 0; y < size; y++) {
    const rowOffset = y * rowSize;
    rawData[rowOffset] = 0;  // filter type: None

    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 1;

    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const inCircle = Math.sqrt(dx * dx + dy * dy) <= radius;

      const pixelOffset = rowOffset + 1 + x * 3;
      if (inCircle) {
        rawData[pixelOffset] = r;
        rawData[pixelOffset + 1] = g;
        rawData[pixelOffset + 2] = b;
      } else {
        // 투명 영역은 흰색으로 (PNG RGB는 alpha 없음 — 배경 흰색)
        rawData[pixelOffset] = 255;
        rawData[pixelOffset + 1] = 255;
        rawData[pixelOffset + 2] = 255;
      }
    }
  }

  const compressed = zlib.deflateSync(rawData, { level: 9 });
  const idat = makePngChunk('IDAT', compressed);
  const iend = makePngChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([PNG_SIGNATURE, ihdr, idat, iend]);
}

// 아이콘 생성 실행
const outputDir = path.dirname(__filename);
console.log('Context-Capture 아이콘 생성 중...');

for (const size of SIZES) {
  // 남색 원 (#1E3A8A)
  const pngBuffer = createSolidPng(size, 30, 58, 138);
  const outputPath = path.join(outputDir, `icon-${size}.png`);
  fs.writeFileSync(outputPath, pngBuffer);
  console.log(`  생성 완료: icon-${size}.png (${size}x${size}px)`);
}

console.log('완료.');
