// 品牌图集的对照表：把 app/src/landmarks/brandmarks.js 里的 32×32 RGBA（base64）按表序贴成一张
// PNG（每格下方标品牌号），放大到看得清。给目检用。
// 用法: node tools/bake/brand-sheet.cjs [out.png]
// 品牌表（brands.py）每次增改后：brand_logos.mjs 重生成图集，本脚本贴成一张对照表，逐格目检——
const fs = require('fs');
const path = require('path');
const { encodePNG } = require('../review/png.cjs');

const here = path.resolve(__dirname, '../..');
const text = fs.readFileSync(path.join(here, 'app/src/landmarks/brandmarks.js'), 'utf8');
const marks = [...text.matchAll(/\{ brand: '([\w-]+)', board: '([\w_]+)', rgba: '([^']+)' \}/g)]
  .map(m => ({ brand: m[1], board: m[2], rgba: Buffer.from(m[3], 'base64') }));
const CELL = 128, LABEL = 20, COLS = 8, S = 32;
const rows = Math.ceil(marks.length / COLS);
const W = COLS * CELL, H = rows * (CELL + LABEL);
const canvas = new Uint8Array(W * H * 4).fill(255);
for (let k = 0; k < marks.length; k++) {
  const { brand, rgba } = marks[k];
  const col = k % COLS, row = (k / COLS) | 0;
  const x0 = col * CELL, y0 = row * (CELL + LABEL);
  const scale = CELL / S;
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    const sx = (x / scale) | 0, sy = (y / scale) | 0;
    const s = (sy * S + sx) * 4, d = ((y0 + y) * W + x0 + x) * 4;
    const cover = rgba[s + 3] / 255;
    canvas[d] = canvas[d] * (1 - cover) + rgba[s] * cover;
    canvas[d + 1] = canvas[d + 1] * (1 - cover) + rgba[s + 1] * cover;
    canvas[d + 2] = canvas[d + 2] * (1 - cover) + rgba[s + 2] * cover;
    canvas[d + 3] = 255;
  }
  // 下方 3×5 的点阵数字标序号
  const label = String(k);
  for (let b = 0; b < label.length; b++) {
    const digit = label.charCodeAt(b) - 48;
    const glyph = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001',
      '111100111001111', '111100111101111', '111001010100100', '111101111101111', '111101111001111'][digit];
    for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 3; gx++) {
      if (glyph[gy * 3 + gx] !== '1') continue;
      for (let py = 0; py < 3; py++) for (let px = 0; px < 3; px++) {
        const x = x0 + 8 + (b * 4 + gx) * 3 + px, y = y0 + CELL + 4 + gy * 3 + py;
        const d = (y * W + x) * 4;
        canvas[d] = canvas[d + 1] = canvas[d + 2] = 30;
      }
    }
  }
}
const out = process.argv[2] || path.join(here, 'out/scratch/brand-sheet.png');
fs.writeFileSync(out, encodePNG(W, H, canvas));
console.log(`${marks.length} marks -> ${out}`);
