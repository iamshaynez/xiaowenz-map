// The chain brands' logo reference pictures, fetched from Wikimedia Commons into tools/bake/logo-refs/<brand>.png.
// brands.py's TABLE names every brand; those without a SPECIAL drawing in brand_logos.mjs need a reference
// here. SEARCHES gives each brand a Commons search phrase and a word its filename must contain (so the first
// hit is the right one); the file comes down as a 320 px PNG thumbnail (Special:FilePath renders SVGs too).
//
// The picked picture is not guaranteed to be the cleanest crop — brand_logos.mjs's CROPS and SPECIAL
// drawings take care of the stubborn ones; check the sheet it makes.
//
// Usage: node tools/bake/fetch-brand-refs.mjs [brand ...]      (no arguments: every brand that lacks a ref)
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const OUT = path.join(ROOT, 'tools/bake/logo-refs');
const UA = { 'User-Agent': 'xiaowenz-city-map/0.2 (contact: local build; runs once per brand table change)' };

// brand: [search phrase, a word the filename should have (any of its words), fallback search phrase]
const SEARCHES = {
  wallace: ['华莱士 logo', '华莱士'],
  dicos: ['德克士 logo', '德克士'],
  laoxiangji: ['老乡鸡 logo', '老乡鸡'],
  cunji: ['乡村基 logo', '乡村基'],
  xibei: ['西贝莜面村 logo', '西贝'],
  taier: ['太二酸菜鱼 logo', '太二'],
  greentea: ['绿茶餐厅 logo', '绿茶'],
  waipojia: ['外婆家 logo', '外婆家'],
  xinbailu: ['新白鹿 logo', '新白鹿'],
  zhiweiguan: ['知味观 logo', '知味观'],
  louwailou: ['楼外楼 logo', '楼外楼'],
  xiaoyang: ['小杨生煎 logo', '小杨生煎'],
  shendacheng: ['沈大成 logo', '沈大成'],
  gongdelin: ['功德林 logo', '功德林'],
  guming: ['古茗 logo', '古茗'],
  auntea: ['沪上阿姨 logo', '沪上'],
  shuyi: ['书亦烧仙草 logo', '书亦'],
  yihetang: ['益禾堂 logo', '益禾堂'],
  manner: ['Manner Coffee logo', 'manner'],
  bianlifeng: ['便利蜂 logo', '便利蜂'],
  yonghui: ['永辉超市 logo', '永辉'],
  vanguard: ['华润万家 logo', '华润万家'],
  lianhua: ['联华超市 logo', '联华'],
  wumart: ['物美超市 logo', '物美'],
  laobaixing: ['老百姓大药房 logo', '老百姓'],
  daxinlin: ['大参林 logo', '大参林'],
  yifeng: ['益丰药房 logo', '益丰'],
  icbc: ['Industrial and Commercial Bank of China logo', 'Industrial_Commercial', '工商银行'],
  ccb: ['China Construction Bank logo', 'Construction_Bank', '建设银行'],
  abc: ['Agricultural Bank of China logo', 'Agricultural_Bank', '农业银行'],
  boc: ['Bank of China logo', 'Bank_of_China'],
  bocom: ['Bank of Communications logo', 'Bank_of_Communications', '交通银行'],
  psbc: ['Postal Savings Bank of China logo', 'Postal_Savings', '邮储银行'],
  cmb: ['China Merchants Bank logo', 'Merchants_Bank', '招商银行'],
  hanting: ['Hanting Hotel logo', 'hanting', '汉庭'],
  quanji: ['JI Hotel logo', 'ji_hotel', '全季酒店'],
  homeinn: ['Home Inn logo', 'home_inn', '如家'],
  atour: ['Atour Hotel logo', 'atour', '亚朵'],
  jinjiang: ['Jinjiang Inn logo', 'jinjiang_inn', '锦江之星'],
  chinamobile: ['China Mobile logo', 'china_mobile', '中国移动'],
  chinaunicom: ['China Unicom logo', 'china_unicom', '中国联通'],
  chinatelecom: ['China Telecom logo', 'china_telecom', '中国电信'],
  wandafilm: ['Wanda Film logo', 'wanda_film', '万达电影'],
  cgv: ['CGV Cinemas logo', 'CGV'],
  xinhua: ['新华书店 logo', '新华书店'],
  sisyphe: ['西西弗书店 logo', '西西弗'],
  huawei: ['Huawei logo', 'huawei'],
  xiaomi: ['Xiaomi logo', 'xiaomi'],
  apple: ['Apple logo', 'apple'],
  honor: ['Honor logo', 'honor', '荣耀'],
  oppo: ['OPPO logo', 'oppo'],
  vivo: ['Vivo logo', 'vivo'],
  sf: ['SF Express logo', 'sf_express', '顺丰'],
  cainiao: ['Cainiao logo', 'cainiao', '菜鸟'],
  jd: ['JD.com logo', 'jd', '京东'],
  tesla: ['Tesla logo', 'tesla'],
  nio: ['NIO logo', 'nio'],
  xpeng: ['XPeng logo', 'xpeng', '小鹏'],
  liauto: ['Li Auto logo', 'li_auto', '理想汽车'],
  byd: ['BYD logo', 'byd'],
  lining: ['Li-Ning logo', 'li-ning', '李宁'],
  anta: ['Anta Sports logo', 'anta'],
  bosideng: ['Bosideng logo', 'bosideng', '波司登'],
  zhouheiya: ['Zhou Hei Ya logo', 'zhou_hei', '周黑鸭'],
  juewei: ['绝味鸭脖 logo', '绝味'],
  babi: ['巴比馒头 logo', '巴比'],
  holiland: ['Holiland logo', 'holiland', '好利来'],
  luxihe: ['泸溪河 logo', '泸溪河'],
  baosifu: ['鲍师傅 logo', '鲍师傅'],
  parisbaguette: ['Paris Baguette logo', 'paris_baguette', '巴黎贝甜'],
};

const sleep = ms => new Promise(done => setTimeout(done, ms));

async function search(phrase, mime) {
  const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&list=search&srnamespace=6&srlimit=20&maxlag=5&srsearch='
    + encodeURIComponent(phrase + (mime ? ` filemime:${mime}` : ''));
  for (let tries = 3; tries; tries--) {
    await sleep(1300);
    const said = await fetch(url, { headers: UA });
    if (said.status === 429) { await sleep(4000 * (4 - tries)); continue; }
    if (!said.ok) throw new Error(`search "${phrase}": HTTP ${said.status}`);
    const got = await said.json();
    return (got.query?.search ?? []).map(hit => hit.title).filter(title => title.startsWith('File:') && /\.(svg|png)$/i.test(title));
  }
  throw new Error(`search "${phrase}": rate limited`);
}

async function download(title, out) {
  // Special:FilePath renders SVGs to a PNG thumbnail at the width asked for; other files come as themselves
  const file = encodeURIComponent(title.replace(/^File:/, '').replace(/ /g, '_'));
  const url = `https://commons.wikimedia.org/wiki/Special:FilePath/${file}?width=320`;
  let said;
  for (let tries = 3; tries; tries--) {
    await sleep(1300);
    said = await fetch(url, { headers: UA, redirect: 'follow' });
    if (said.status === 429) { await sleep(4000 * (4 - tries)); continue; }
    break;
  }
  if (!said.ok) throw new Error(`download "${title}": HTTP ${said.status}`);
  const bytes = Buffer.from(await said.arrayBuffer());
  if (bytes.length < 600) throw new Error(`download "${title}": ${bytes.length} bytes, not a picture`);
  if (!bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) throw new Error(`download "${title}": not a PNG`);
  fs.writeFileSync(out, bytes);
  return bytes.length;
}

const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SEARCHES).filter(brand => !fs.existsSync(path.join(OUT, `${brand}.png`)));
fs.mkdirSync(OUT, { recursive: true });
let got = 0;
for (const brand of wanted) {
  const phrases = SEARCHES[brand];
  if (!phrases) { console.log(`${brand}: no search phrase`); continue; }
  const [phrase, hint, fallback] = phrases;
  const words = hint.toLowerCase().split(/[\s_]+/);
  let pick = null;
  for (const tryPhrase of [phrase, ...(fallback ? [fallback] : [])]) {
    let titles = [];
    try {
      titles = await search(tryPhrase, 'image/svg+xml');       // logos on Commons are SVGs more often than not
      if (!titles.length) titles = await search(tryPhrase);
    } catch (error) { console.log(`${brand}: ${error.message}`); continue; }
    pick = titles.find(title => words.some(word => title.toLowerCase().replace(/[ _-]/g, ' ').includes(word)))
      ?? titles.find(title => /logo|logotype|wordmark/i.test(title));
    if (pick) break;
  }
  if (!pick) { console.log(`${brand}: no picture on Commons for "${phrase}"`); continue; }
  try {
    const bytes = await download(pick, path.join(OUT, `${brand}.png`));
    console.log(`${brand}: ${bytes} bytes <- ${pick}`);
    got++;
  } catch (error) {
    console.log(`${brand}: ${error.message}`);
  }
}
console.log(`fetched ${got}/${wanted.length}`);
