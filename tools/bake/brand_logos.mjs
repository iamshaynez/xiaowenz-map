// The chain brands' signboard pictures: each brand's real logo, taken from the reference image in
// logo-refs/<brand>.png (searched and picked by hand; the sources are the Wikipedia logo files and
// news/brand-design pages, recorded in wiki-picks notes in the repo history), cut to its subject,
// squared, downsampled to 32×32, quantized to at most ten colours of its own, and laid over the brand's
// board colour. The result is written as app/src/landmarks/brandmarks.js — one RGBA picture a brand,
// which the page's atlas (shaders-brands.js) samples whole.
//
// The order of BRANDS is the order of pixelcity/brands.py's TABLE — the bake writes brand ids in that
// order; the page checks its copy against index.json's brandMarks at boot. The board colours here are
// brands.py's own (`colour`), duplicated: a mismatch would only repaint the background.
//
// Usage: node tools/bake/brand_logos.mjs      (from the repository root; writes brandmarks.js in place)
import fs from 'node:fs';
import path from 'node:path';
import { readPNG } from '../review/png.cjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const S = 32;
const BOARDS = {                       // 与 pixelcity/brands.py 的 TABLE.colour 一致
  mcd: 'brand_red',
  kfc: 'brand_red',
  pizza_hut: 'brand_red',
  burger_king: 'brand_orange',
  tastien: 'brand_gold',
  starbucks: 'brand_green',
  luckin: 'brand_navy',
  cotti: 'brand_red',
  heytea: 'panel_white',
  nayuki: 'panel_white',
  mixue: 'brand_red',
  chabaidao: 'brand_orange',
  chagee: 'glass_teal',
  haidilao: 'brand_red',
  familymart: 'brand_blue',
  seven_eleven: 'brand_orange',
  lawson: 'brand_blue',
  hema: 'brand_blue',
  sam: 'glass_teal',
  walmart: 'brand_blue',
  rtmart: 'brand_orange',
  uniqlo: 'brand_red',
  miniso: 'brand_red',
  wallace: 'brand_red',
  dicos: 'brand_orange',
  laoxiangji: 'brand_gold',
  cunji: 'brand_red',
  xibei: 'brand_red',
  taier: 'tile_dark',
  greentea: 'brand_green',
  waipojia: 'brand_orange',
  xinbailu: 'brand_red',
  zhiweiguan: 'brand_red',
  louwailou: 'brand_navy',
  xiaoyang: 'brand_red',
  shendacheng: 'brand_red',
  gongdelin: 'brand_green',
  guming: 'brand_red',
  auntea: 'brand_navy',
  shuyi: 'brand_red',
  yihetang: 'brand_green',
  manner: 'brand_blue',
  bianlifeng: 'brand_red',
  yonghui: 'brand_green',
  vanguard: 'brand_red',
  lianhua: 'brand_blue',
  wumart: 'brand_green',
  laobaixing: 'brand_green',
  daxinlin: 'brand_blue',
  yifeng: 'brand_blue',
  icbc: 'brand_red',
  ccb: 'brand_blue',
  abc: 'brand_green',
  boc: 'brand_red',
  bocom: 'brand_navy',
  psbc: 'brand_green',
  cmb: 'brand_red',
  hanting: 'brand_gold',
  quanji: 'tile_brown',
  homeinn: 'brand_orange',
  atour: 'brick_red',
  jinjiang: 'brand_blue',
  chinamobile: 'brand_blue',
  chinaunicom: 'brand_red',
  chinatelecom: 'brand_blue',
  wandafilm: 'brand_red',
  cgv: 'brand_red',
  xinhua: 'brand_red',
  sisyphe: 'brick_red',
  huawei: 'brand_red',
  xiaomi: 'brand_orange',
  apple: 'panel_white',
  honor: 'brand_navy',
  oppo: 'brand_green',
  vivo: 'brand_blue',
  sf: 'tile_dark',
  cainiao: 'brand_blue',
  jd: 'brand_red',
  tesla: 'brand_red',
  nio: 'brand_navy',
  xpeng: 'brand_green',
  liauto: 'brand_gold',
  byd: 'brand_red',
  lining: 'brand_red',
  anta: 'brand_red',
  bosideng: 'brand_navy',
  zhouheiya: 'brand_orange',
  juewei: 'brand_red',
  babi: 'brand_gold',
  holiland: 'brand_red',
  luxihe: 'brand_navy',
  baosifu: 'brand_blue',
  parisbaguette: 'brand_blue',
  ultraman: 'window_dark',
  // 东京与纽约的品牌（2026-12），与 pixelcity/brands.py 的 TABLE 一致
  doutor: 'brand_blue',
  tullys: 'brand_red',
  komeda: 'brand_navy',
  blue_bottle: 'panel_white',
  yoshinoya: 'brand_orange',
  sukiya: 'brand_gold',
  matsuya: 'brand_blue',
  marugame: 'brand_orange',
  saizeriya: 'brand_red',
  gusto: 'brand_green',
  gyukaku: 'tile_dark',
  tenya: 'brand_orange',
  nakau: 'brand_orange',
  ministop: 'brand_orange',
  mybasket: 'brand_orange',
  aeon: 'brand_red',
  life: 'brand_red',
  donki: 'brand_gold',
  muji: 'tile_brown',
  gu: 'brand_orange',
  nitori: 'brand_blue',
  yodobashi: 'brand_gold',
  biccamera: 'brand_gold',
  bookoff: 'brand_green',
  matsukiyo: 'brand_gold',
  tsuruha: 'brand_blue',
  welcia: 'brand_green',
  mufg: 'brand_red',
  smbc: 'brand_green',
  mizuho: 'brand_blue',
  yucho: 'brand_gold',
  toyoko: 'brand_green',
  apa: 'tile_dark',
  dunkin: 'brand_orange',
  subway: 'brand_green',
  chickfila: 'brand_red',
  wendys: 'brand_red',
  popeyes: 'brand_orange',
  shake_shack: 'glass_teal',
  chipotle: 'tile_brown',
  sweetgreen: 'brand_green',
  pret: 'brand_red',
  tim_hortons: 'brand_red',
  cvs: 'brand_red',
  walgreens: 'brand_blue',
  duane_reade: 'brand_navy',
  chase: 'brand_navy',
  bank_of_america: 'brand_red',
  citibank: 'brand_blue',
  td_bank: 'brand_green',
  whole_foods: 'brand_green',
  trader_joes: 'brand_red',
  target: 'brand_red',
  keyfood: 'brand_red',
  best_buy: 'brand_gold',
  t_mobile: 'brand_red',
  verizon: 'brand_red',
  att: 'brand_blue',
  usps: 'brand_blue',
  ups: 'tile_brown',
  fedex: 'brand_navy',
  h_and_m: 'brand_red',
  zara: 'tile_dark',
  macys: 'brand_red',
  sephora: 'tile_dark',
};

// ---- 品类通用字标：Commons 上找不到参考图的本土连锁（华莱士、古茗、永辉……）借一类一张的通用
// 图形——汉堡、碗筷、奶茶杯、购物袋、药十字、¥、床、手机、书、衣服、鸡腿、蒸笼——板色与字标色
// 仍是品牌自己的（表里抄的）。像素尺度下认色认形，不认字。
const BRANDS = Object.keys(BOARDS);
// 有些参考图构图不干净：手动给出裁剪框（参考图自己的像素坐标），只取其中干净的主体。
const CROPS = {
  chabaidao: { x: 60, y: 55, w: 260, h: 420 },       // 最左边那只干净的熊猫
  haidilao: { x: 55, y: 42, w: 165, h: 155 },        // 左上角的红色 Hi 印
};
function onBoard(boardName, markName, draw) {
  const board = palette[boardName], mark = palette[markName];
  const rgba = new Uint8Array(S * S * 4);
  for (let i = 0; i < rgba.length; i += 4) { rgba[i] = board[0]; rgba[i + 1] = board[1]; rgba[i + 2] = board[2]; rgba[i + 3] = 255; }
  const put = (x0, y0, x1, y1, c = mark) => {
    for (let y = Math.max(0, y0); y <= Math.min(S - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(S - 1, x1); x++) {
      const o = (y * S + x) * 4;
      rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255;
    }
  };
  draw(put);
  return rgba;
}
const GLYPHS = {
  burger: put => { put(5, 9, 26, 13); put(7, 14, 24, 15, palette.panel_white); put(5, 16, 26, 21); },
  bowl: put => { put(7, 15, 24, 25); put(9, 12, 22, 14, palette.panel_white); for (let i = 0; i < 8; i++) { put(17 + i, 4 + i); put(19 + i, 3 + i); } },
  teacup: put => { put(20, 3, 22, 10); put(8, 9, 23, 11); put(9, 12, 22, 25); put(11, 14, 12, 22, palette.panel_white); },
  bag: put => { put(10, 5, 11, 11); put(20, 5, 21, 11); put(7, 10, 24, 26); put(9, 13, 22, 14, palette.panel_white); },
  cross: put => { put(13, 6, 18, 25); put(6, 13, 25, 18); },
  yen: put => { for (let i = 0; i < 5; i++) { put(10 + i, 5 + i); put(21 - i, 5 + i); } put(12, 10, 19, 11); put(12, 13, 19, 14); put(15, 10, 16, 24); },
  bed: put => { put(5, 8, 7, 22); put(7, 14, 26, 21); put(9, 11, 13, 14, palette.panel_white); put(23, 21, 24, 25); put(6, 22, 7, 25); },
  phone: put => { put(10, 5, 21, 27); put(12, 7, 19, 20, palette.panel_white); put(15, 23, 16, 24); },
  book: put => { put(4, 8, 15, 24); put(16, 8, 27, 24); put(15, 8, 16, 24, palette.panel_white); put(4, 24, 27, 26); },
  shirt: put => { put(10, 10, 21, 25); put(4, 10, 9, 16); put(22, 10, 27, 16); put(13, 10, 18, 11, palette.panel_white); },
  drumstick: put => { put(7, 8, 19, 19); put(19, 17, 23, 20, palette.panel_white); put(23, 15, 25, 17, palette.panel_white); put(23, 20, 25, 22, palette.panel_white); },
  steamer: put => { put(5, 13, 26, 18); put(5, 19, 26, 24); put(4, 18, 27, 19); put(9, 7, 10, 11, palette.panel_white); put(15, 5, 16, 9, palette.panel_white); put(21, 7, 22, 11, palette.panel_white); },
  car: put => { put(4, 14, 27, 21); put(8, 10, 23, 15); put(7, 21, 11, 25); put(20, 21, 24, 25); put(11, 16, 14, 19, palette.panel_white); put(17, 16, 20, 19, palette.panel_white); },
  truck: put => { put(3, 9, 18, 22); put(18, 13, 27, 22); put(6, 22, 10, 26); put(21, 22, 25, 26); put(20, 15, 25, 19, palette.panel_white); },
  screen: put => { put(3, 6, 28, 22); put(5, 8, 26, 20, palette.panel_white); put(12, 22, 19, 24); put(9, 24, 22, 26); },
};
const GENERIC = {
  wallace: ['burger', 'brand_red', 'brand_gold'],
  dicos: ['burger', 'brand_orange', 'brand_red'],
  cunji: ['burger', 'brand_red', 'panel_white'],
  laoxiangji: ['bowl', 'brand_gold', 'brand_red'],
  xibei: ['bowl', 'brand_red', 'panel_white'],
  taier: ['bowl', 'tile_dark', 'brand_gold'],
  greentea: ['bowl', 'brand_green', 'panel_white'],
  waipojia: ['bowl', 'brand_orange', 'panel_white'],
  xinbailu: ['bowl', 'brand_red', 'panel_white'],
  zhiweiguan: ['bowl', 'brand_red', 'brand_gold'],
  louwailou: ['bowl', 'brand_navy', 'brand_gold'],
  xiaoyang: ['bowl', 'brand_red', 'panel_white'],
  shendacheng: ['bowl', 'brand_red', 'brand_gold'],
  gongdelin: ['bowl', 'brand_green', 'panel_white'],
  guming: ['teacup', 'brand_red', 'panel_white'],
  auntea: ['teacup', 'brand_navy', 'brand_red'],
  shuyi: ['teacup', 'brand_red', 'brand_gold'],
  yihetang: ['teacup', 'brand_green', 'panel_white'],
  cotti: ['teacup', 'brand_red', 'panel_white'],
  heytea: ['teacup', 'panel_white', 'window_dark'],
  nayuki: ['teacup', 'panel_white', 'brand_red'],
  bianlifeng: ['bag', 'brand_red', 'brand_gold'],
  yonghui: ['bag', 'brand_green', 'brand_red'],
  vanguard: ['bag', 'brand_red', 'panel_white'],
  lianhua: ['bag', 'brand_blue', 'brand_red'],
  wumart: ['bag', 'brand_green', 'brand_red'],
  laobaixing: ['cross', 'brand_green', 'panel_white'],
  daxinlin: ['cross', 'brand_blue', 'panel_white'],
  yifeng: ['cross', 'brand_blue', 'brand_green'],
  cmb: ['yen', 'brand_red', 'panel_white'],
  hanting: ['bed', 'brand_gold', 'tile_dark'],
  quanji: ['bed', 'tile_brown', 'panel_white'],
  atour: ['bed', 'brick_red', 'panel_white'],
  jinjiang: ['bed', 'brand_blue', 'brand_gold'],
  homeinn: ['bed', 'brand_orange', 'panel_white'],
  chinamobile: ['phone', 'brand_blue', 'panel_white'],
  chinaunicom: ['phone', 'brand_red', 'panel_white'],
  chinatelecom: ['phone', 'brand_blue', 'brand_red'],
  xinhua: ['book', 'brand_red', 'panel_white'],
  sisyphe: ['book', 'brick_red', 'brand_gold'],
  bosideng: ['shirt', 'brand_navy', 'panel_white'],
  zhouheiya: ['drumstick', 'brand_orange', 'tile_dark'],
  juewei: ['drumstick', 'brand_red', 'brand_gold'],
  babi: ['steamer', 'brand_gold', 'brand_red'],
  wandafilm: ['screen', 'brand_red', 'brand_gold'],
  tesla: ['car', 'brand_red', 'panel_white'],
  liauto: ['car', 'brand_gold', 'panel_white'],
  sf: ['truck', 'tile_dark', 'brand_red'],
  // 东京：饭碗与药妆（Commons 上没有干净的参考图，借品类通用字标）
  doutor: ['teacup', 'brand_blue', 'panel_white'],
  tullys: ['teacup', 'brand_red', 'panel_white'],
  komeda: ['teacup', 'brand_navy', 'panel_white'],
  blue_bottle: ['teacup', 'panel_white', 'brand_navy'],
  yoshinoya: ['bowl', 'brand_orange', 'panel_white'],
  sukiya: ['bowl', 'brand_gold', 'brand_red'],
  matsuya: ['bowl', 'brand_blue', 'brand_gold'],
  marugame: ['bowl', 'brand_orange', 'tile_dark'],
  saizeriya: ['bowl', 'brand_red', 'panel_white'],
  gusto: ['bowl', 'brand_green', 'panel_white'],
  gyukaku: ['drumstick', 'tile_dark', 'brand_red'],
  tenya: ['bowl', 'brand_orange', 'panel_white'],
  nakau: ['bowl', 'brand_orange', 'brand_red'],
  ministop: ['bag', 'brand_orange', 'panel_white'],
  mybasket: ['bag', 'brand_orange', 'panel_white'],
  aeon: ['bag', 'brand_red', 'panel_white'],
  life: ['bag', 'brand_red', 'brand_gold'],
  donki: ['bag', 'brand_gold', 'brand_red'],
  muji: ['bag', 'tile_brown', 'panel_white'],
  gu: ['shirt', 'brand_orange', 'tile_dark'],
  nitori: ['bag', 'brand_blue', 'panel_white'],
  yodobashi: ['screen', 'brand_gold', 'tile_dark'],
  biccamera: ['screen', 'brand_gold', 'panel_white'],
  bookoff: ['book', 'brand_green', 'panel_white'],
  matsukiyo: ['cross', 'brand_gold', 'panel_white'],
  tsuruha: ['cross', 'brand_blue', 'panel_white'],
  welcia: ['cross', 'brand_green', 'panel_white'],
  mufg: ['yen', 'brand_red', 'panel_white'],
  smbc: ['yen', 'brand_green', 'panel_white'],
  mizuho: ['yen', 'brand_blue', 'panel_white'],
  yucho: ['yen', 'brand_gold', 'brand_red'],
  toyoko: ['bed', 'brand_green', 'panel_white'],
  apa: ['bed', 'tile_dark', 'panel_white'],
  // 纽约：药房、银行与快餐
  dunkin: ['burger', 'brand_orange', 'panel_white'],
  subway: ['burger', 'brand_green', 'panel_white'],
  chickfila: ['drumstick', 'brand_red', 'panel_white'],
  wendys: ['burger', 'brand_red', 'panel_white'],
  popeyes: ['drumstick', 'brand_orange', 'brand_red'],
  shake_shack: ['burger', 'glass_teal', 'panel_white'],
  chipotle: ['bowl', 'tile_brown', 'panel_white'],
  sweetgreen: ['bowl', 'brand_green', 'panel_white'],
  pret: ['teacup', 'brand_red', 'panel_white'],
  tim_hortons: ['teacup', 'brand_red', 'brand_gold'],
  cvs: ['cross', 'brand_red', 'panel_white'],
  walgreens: ['cross', 'brand_blue', 'panel_white'],
  duane_reade: ['cross', 'brand_navy', 'panel_white'],
  chase: ['yen', 'brand_navy', 'panel_white'],
  bank_of_america: ['yen', 'brand_red', 'panel_white'],
  citibank: ['yen', 'brand_blue', 'panel_white'],
  td_bank: ['yen', 'brand_green', 'panel_white'],
  whole_foods: ['bag', 'brand_green', 'panel_white'],
  trader_joes: ['bag', 'brand_red', 'panel_white'],
  target: ['bag', 'brand_red', 'panel_white'],
  keyfood: ['bag', 'brand_red', 'brand_gold'],
  best_buy: ['screen', 'brand_gold', 'panel_white'],
  t_mobile: ['phone', 'brand_red', 'panel_white'],
  verizon: ['phone', 'brand_red', 'tile_dark'],
  att: ['phone', 'brand_blue', 'panel_white'],
  usps: ['truck', 'brand_blue', 'panel_white'],
  ups: ['truck', 'tile_brown', 'brand_gold'],
  fedex: ['truck', 'brand_navy', 'brand_orange'],
  h_and_m: ['shirt', 'brand_red', 'panel_white'],
  zara: ['shirt', 'tile_dark', 'panel_white'],
  macys: ['bag', 'brand_red', 'panel_white'],
  sephora: ['bag', 'tile_dark', 'panel_white'],
};

// 没有干净参考的品牌，就地程序化画（塔斯汀的海报图裁不出干净主体；罗森的参考太淡——
// 它的招牌本来就是蓝底白牛奶瓶，画一只）
function drawLawson() {
  const rgba = new Uint8Array(S * S * 4);
  const blue = palette.brand_blue, white = palette.panel_white;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = (y * S + x) * 4;
    rgba[o] = blue[0]; rgba[o + 1] = blue[1]; rgba[o + 2] = blue[2]; rgba[o + 3] = 255;
  }
  const inBottle = (x, y) => (y >= 3 && y <= 7 && x >= 12 && x <= 19)          // the cap
    || (y >= 8 && y <= 11 && x >= 13 && x <= 18)                                // the neck
    || (y >= 12 && y <= 28 && x >= 9 && x <= 22 && !(y > 25 && (x < 11 || x > 20))); // the body, rounded below
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    if (inBottle(x, y)) {
      const o = (y * S + x) * 4;
      rgba[o] = white[0]; rgba[o + 1] = white[1]; rgba[o + 2] = white[2];
    }
  }
  return rgba;
}
function drawTastien() {
  const rgba = new Uint8Array(S * S * 4);
  const seat = palette.brand_gold, red = palette.brand_red, white = palette.panel_white;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = (y * S + x) * 4;
    const dx = Math.max(6 - x, 0, x - 25), dy = Math.max(6 - y, 0, y - 25);
    const inside = dx * dx + dy * dy <= 25;
    const c = inside ? (y >= 13 && y <= 18 ? white : red) : seat;
    rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255;
  }
  return rgba;
}
// 奥特曼：汀岸芷兰轩 11# 楼顶大牌的那张"照片"（初代奥特曼的半身像——银身红纹、金眼、胸前彩色计时器），
// 夜色板上一尊正面立像。没有干净的参考图可裁，就地按形制画。
function drawUltraman() {
  const rgba = new Uint8Array(S * S * 4);
  const night = palette.window_dark, silver = palette.metal_pale, shade = palette.concrete_grey,
        red = palette.brand_red, eye = palette.gild, timer = palette.glass_blue, white = palette.panel_white;
  const put = (x0, y0, x1, y1, c) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const o = (y * S + x) * 4;
      rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255;
    }
  };
  put(0, 0, 31, 31, night);
  put(15, 0, 16, 2, silver);                       // 头顶的鳍
  put(12, 2, 19, 9, silver);                       // 头
  put(10, 4, 21, 7, silver);                       // 头展宽的一截
  put(12, 10, 13, 10, shade); put(18, 10, 19, 10, shade);   // 两颊的暗面
  put(12, 5, 14, 7, eye); put(17, 5, 19, 7, eye);           // 一双金眼
  put(12, 5, 12, 5, white); put(19, 7, 19, 7, white);       // 眼里的光
  put(14, 9, 17, 11, silver);                      // 颈
  put(9, 12, 22, 26, silver);                      // 躯干
  put(9, 12, 12, 13, red); put(19, 12, 22, 13, red);        // 红的肩甲
  put(10, 15, 11, 22, red); put(20, 15, 21, 22, red);       // 两道红纹顺着躯干下去
  put(15, 14, 16, 15, timer); put(15, 14, 15, 14, white);   // 胸口的彩色计时器
  put(6, 14, 8, 24, silver); put(23, 14, 25, 24, silver);   // 两臂
  put(6, 18, 8, 19, red); put(23, 18, 25, 19, red);         // 臂上的红箍
  put(5, 25, 8, 27, silver); put(23, 25, 26, 27, silver);   // 拳头
  put(10, 24, 21, 25, red);                        // 腰间的红带
  return rgba;
}

// 面包：一家烘焙店的一只圆面包，斜搭两道烤痕。Commons 上找不到图的三家烘焙店（鲍师傅、泸溪河、
// 巴黎贝甜）就画它——品牌色板各有各的，同一种面包不碍事。
function drawBread() {
  const rgba = new Uint8Array(S * S * 4);
  const board = palette.brand_gold, crust = palette.tile_brown, shine = palette.plaster_cream;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = (y * S + x) * 4;
    rgba[o] = board[0]; rgba[o + 1] = board[1]; rgba[o + 2] = board[2]; rgba[o + 3] = 255;
  }
  const inBread = (x, y) => {
    const dx = x - 16, dy = (y - 17) / 0.72;
    return dx * dx + dy * dy <= 121;                      // 一只扁椭圆
  };
  const slash = (x, y) => ((x + y) % 9) < 2;              // 两道斜的烤痕
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    if (!inBread(x, y)) continue;
    const c = y < 12 ? shine : (slash(x, y) ? crust : board);
    const o = (y * S + x) * 4;
    rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255;
  }
  return rgba;
}
const SPECIAL = { tastien: () => drawTastien(), lawson: () => drawLawson(), ultraman: () => drawUltraman(),
  baosifu: () => drawBread(), luxihe: () => drawBread(), parisbaguette: () => drawBread(), holiland: () => drawBread() };

const palette = JSON.parse(fs.readFileSync(path.join(ROOT, 'app/palette.json'), 'utf8')).colours;

// the picture's subject: the box of pixels that are not the background. A reference with alpha keeps
// everything alpha admits; an opaque one is trimmed against its corner colour.
function subject(img) {
  const alpha = img.data.some((v, i) => i % 4 === 3 && v < 200);
  const bg = alpha ? null : corner(img);
  let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const i = (y * img.w + x) * 4;
    const keep = alpha ? img.data[i + 3] >= 40 : (Math.abs(img.data[i] - bg[0]) > 24 || Math.abs(img.data[i + 1] - bg[1]) > 24 || Math.abs(img.data[i + 2] - bg[2]) > 24);
    if (!keep) continue;
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  if (x1 < 0) throw new Error('the reference is one flat colour');
  return { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

function corner(img) {
  const picks = [0, img.w - 1, (img.h - 1) * img.w, (img.h * img.w - 1)].map(i => [img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]]);
  return picks[0];
}

// box-average downsample with alpha weighted in, then the board behind it
function downsample(img, box, board) {
  // 字标类是横的、徽章类是方的：先把主体框放成正方形（短边留白），缩放后不变形
  const side = Math.max(box.w, box.h);
  const square = {
    x0: box.x0 - Math.floor((side - box.w) / 2),
    y0: box.y0 - Math.floor((side - box.h) / 2),
    w: side, h: side,
  };
  const rgba = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const sx0 = square.x0 + Math.floor(square.w * x / S), sx1 = Math.max(sx0 + 1, square.x0 + Math.floor(square.w * (x + 1) / S));
    const sy0 = square.y0 + Math.floor(square.h * y / S), sy1 = Math.max(sy0 + 1, square.y0 + Math.floor(square.h * (y + 1) / S));
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let sy = sy0; sy < sy1; sy++) for (let sx = sx0; sx < sx1; sx++) {
      const inPic = sx >= 0 && sy >= 0 && sx < img.w && sy < img.h;
      const i = (sy * img.w + sx) * 4;
      const al = inPic ? img.data[i + 3] / 255 : 0;
      r += (inPic ? img.data[i] : board[0]) * al; g += (inPic ? img.data[i + 1] : board[1]) * al; b += (inPic ? img.data[i + 2] : board[2]) * al; a += al; n++;
    }
    const cover = a / Math.max(n, 1);
    const o = (y * S + x) * 4;
    if (cover < 0.4) { rgba.set([...board, 255], o); continue; }
    rgba[o] = Math.round(r / a); rgba[o + 1] = Math.round(g / a); rgba[o + 2] = Math.round(b / a); rgba[o + 3] = 255;
  }
  return rgba;
}

// a pixel picture keeps at most ten colours of its own: round to 32-steps, drop the rare, snap the rest
function quantize(rgba, most = 10) {
  const buckets = new Map();
  for (let i = 0; i < rgba.length; i += 4) {
    const key = [rgba[i], rgba[i + 1], rgba[i + 2]].map(v => Math.min(31, Math.round(v / 8))).join(',');
    buckets.set(key, (buckets.get(key) || 0) + 1);
  }
  let seats = [...buckets.keys()].map(key => ({ key: key.split(',').map(Number), n: buckets.get(key) }));
  seats.sort((a, b) => b.n - a.n);
  while (seats.length > most) {
    const last = seats[seats.length - 1];
    let bestAt = 0, bestD = Infinity;
    for (let k = 0; k < seats.length - 1; k++) {
      const d = last.key.reduce((sum, v, c) => sum + (v - seats[k].key[c]) ** 2, 0);
      if (d < bestD) { bestD = d; bestAt = k; }
    }
    seats[bestAt].n += last.n;
    seats.splice(seats.length - 1, 1);
  }
  for (let i = 0; i < rgba.length; i += 4) {
    const key = [rgba[i], rgba[i + 1], rgba[i + 2]].map(v => Math.min(31, Math.round(v / 8)));
    let best = seats[0], bestD = Infinity;
    for (const seat of seats) {
      const d = key.reduce((sum, v, c) => sum + (v - seat.key[c]) ** 2, 0);
      if (d < bestD) { bestD = d; best = seat; }
    }
    rgba[i] = Math.min(255, best.key[0] * 8 + 4); rgba[i + 1] = Math.min(255, best.key[1] * 8 + 4); rgba[i + 2] = Math.min(255, best.key[2] * 8 + 4);
  }
  return rgba;
}

function buildLogo(brand) {
  if (SPECIAL[brand]) return { brand, board: BOARDS[brand], rgba: Buffer.from(SPECIAL[brand]()).toString('base64') };
  const generic = GENERIC[brand];
  const ref = path.join(ROOT, 'tools/bake/logo-refs', `${brand}.png`);
  if (generic && !fs.existsSync(ref)) {
    const [glyph, boardName, markName] = generic;
    return { brand, board: boardName, rgba: Buffer.from(onBoard(boardName, markName, GLYPHS[glyph])).toString('base64') };
  }
  const img = readPNG(ref);
  const board = palette[BOARDS[brand]];
  const crop = CROPS[brand];
  const box0 = crop
    ? { x0: crop.x, y0: crop.y, w: crop.w, h: crop.h }
    : subject(img);
  const box = { ...box0, w: Math.min(box0.w, img.w - box0.x0), h: Math.min(box0.h, img.h - box0.y0) };
  const rgba = quantize(downsample(img, box, board));
  return { brand, board: BOARDS[brand], rgba: Buffer.from(rgba).toString('base64') };
}

const logos = BRANDS.map(buildLogo);

const header = `// The chain brands' signboard pictures: each brand's real logo, downsampled to 32×32 from the
// reference in tools/bake/logo-refs/<brand>.png by tools/bake/brand_logos.mjs (which re-creates this
// file). One RGBA picture a brand, the board colour already behind it; the atlas (below) is sampled
// whole by shaders-brands.js. The order is pixelcity/brands.py's TABLE — index.json's brandMarks
// carries it and the page checks the two against each other at boot.
export const BRAND_LOGOS = [`;
const body = logos.map(l => `  { brand: '${l.brand}', board: '${l.board}', rgba: '${l.rgba}' },`).join('\n');
const tail = `];

// 每个品牌一张 32×32 的纹理，按 BRAND_LOGOS 的顺序（=品牌的编号）排好；绘制时按编号取用。
export function brandTextures(gl) {
  const size = 32;
  const textures = BRAND_LOGOS.map((logo, i) => {
    const bytes = Uint8Array.from(atob(logo.rgba), c => c.charCodeAt(0));
    if (bytes.length !== size * size * 4) throw new Error(logo.brand + ' 的招牌画不是 ' + size + '×' + size);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  });
  return { textures, count: textures.length };
}
`;
const out = path.join(ROOT, 'app/src/landmarks/brandmarks.js');
fs.writeFileSync(out, `${header}\n${body}\n${tail}`, 'utf8');
console.log(`-> ${out} (${fs.statSync(out).size} bytes)`);
