// 分享图（OG image）：每个城市页一张、首页一张，烘在 app/og/ 下，页面 <head> 里指向它们。
// 图是这座城自己的渲染拼出来的：先用页面自己飞到选中的地标（tools/deploy/seo.json 的 picks），
// 一处一张定格；再把这几张实拍在 og.html 的版式里拼成 1200x630 的一张——纸白、墨字、一枚红点，
// 和站点同一张纸、同一支墨。
//
// Usage: NODE_PATH="$(npm root -g)" node tools/review/og.cjs [shots|home|compose|all] [city|home]
//   shots   飞到每座城选中的地标，定格到 out/og/shots/<city>-<序号>.png（1200x630）
//   home    首页的地球定格到 out/og/shots/home.png（转到六城都能看见的角度）
//   compose 按 og.html 的版式拼成 app/og/<名字>.png
//   all     以上全部；city 只做一座城
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

const root = path.resolve(__dirname, '../..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5392;
const W = 1200, H = 630;
const CITY_IDS = ['hz', 'cd', 'bj', 'sh', 'dj', 'ny'];
const SEO = require('../deploy/seo.json');
// 个别选片的推近倍数（缺省 1.45）：地标小、周围留白多的推得更近；一座城一个名字一张
const PICK_ZOOM = {
  sh: { 东方明珠: 2.0, 武康大楼: 1.9 },
  bj: { '天坛·祈年殿': 1.9 },
  cd: { '安顺廊桥·九眼桥': 1.8, '望江楼·崇丽阁': 2.0, 天府熊猫塔: 2.3, 环球中心: 1.1 },
  dj: { 东京晴空塔: 1.7, 雷门: 2.4 },
  ny: { 自由女神像: 3.0, 熨斗大厦: 1.9 },
};

const mode = process.argv[2] || 'all';
const only = process.argv[3];
const want = name => !only || only === name;

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  const server = spawn('node', [path.join(root, 'serve.mjs')], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 50; i++) {
      try {
        if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break;
      } catch {
        // not up yet
      }
      await wait(200);
    }
    browser = await chromium.launch({ executablePath: CHROME, headless: true });

    // ---- shots: 飞到地标，一处一张定格。先照页面自己的取景飞过去，再换一张稍立一点、推近一点的
    //      “肖像”姿态（place() 同一个公式；调好过 pitch 的地标尊重原调），竖幅裁切不显小
    if (mode === 'shots' || mode === 'all') {
      for (const city of CITY_IDS.filter(want)) {
        const picks = SEO.cities[city].picks;
        const page = await browser.newPage({ viewport: { width: W, height: H } });
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.goto(`http://127.0.0.1:${PORT}/${city}?ui=off`);
        await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 120000 });
        await page.evaluate(() => { window.__city.freeze(true); window.__city.renderer.cloud = 0; });
        for (let k = 0; k < picks.length; k++) {
          const match = picks[k].match;
          const found = await page.evaluate(m => {
            const list = window.__city.landmarks.filter(l => !l.hidden);
            return list.find(l => l.title === m) || list.find(l => l.name === m)
              || list.find(l => (l.title || '').includes(m)) || list.find(l => (l.title || '') && m.includes(l.title));
          }, match);
          if (!found) throw new Error(`${city}: 选片 "${match}" 在页面上没有对着哪处地标`);
          await page.evaluate(id => window.__city.flyTo(id, 0), found.id);
          await page.waitForFunction(() => !window.__city.flying(), null, { timeout: 30000 });
          await page.evaluate(({ id, zoom }) => {
            const app = window.__city, l = app.landmarks.find(x => x.id === id), base = app.ui.target();
            const height = (l.ground ?? 0) - (l.bed ?? 2) + (l.focus ?? 8);
            const pitch = l.view.pitch !== undefined ? l.view.pitch : Math.max(0.35, Math.PI / 6 - 0.07);
            const scale = Math.min(4, base.scale * zoom);
            const dv = height * Math.cos(pitch) / Math.sin(pitch);
            const rx = dv * Math.SQRT1_2, ry = dv * Math.SQRT1_2;
            app.ui.enter({ x: l.x + rx * Math.cos(base.yaw) + ry * Math.sin(base.yaw),
                           y: l.y - rx * Math.sin(base.yaw) + ry * Math.cos(base.yaw), scale, pitch, yaw: base.yaw }, 0);
          }, { id: found.id, zoom: PICK_ZOOM[city]?.[match] ?? 1.45 });
          await page.waitForFunction(() => !window.__city.flying(), null, { timeout: 30000 });
          await page.evaluate(async () => {
            await window.__city.settle(30000);
            document.getElementById('note').hidden = true;
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          });
          const file = path.join(root, 'out', 'og', 'shots', `${city}-${k}.png`);
          await page.screenshot({ path: file });
          console.log(`${city}-${k}  ${match}`);
        }
        if (errors.length) throw new Error(`${city}: ${errors[0]}`);
        await page.close();
      }
    }

    // ---- home: 地球自己的定格。转到东经 122° 的正面（华东五城在眼前，东京在右上），红点是页面本来就有的
    if ((mode === 'home' || mode === 'all') && want('home')) {
      const page = await browser.newPage({ viewport: { width: W, height: H } });
      await page.goto(`http://127.0.0.1:${PORT}/`);
      await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 120000 });
      await page.evaluate(() => {
        window.__home.globe.resize(500, 3);
        window.__home.globe.spin = -122 * Math.PI / 180;    // 面对的经度 = -spin（globe.js 的角度约定）
        window.__home.globe.tilt = 30 * Math.PI / 180;
        for (const el of document.querySelectorAll('#home-menu, #home-motto, #home-readout, #home-hint, .marker .tag')) el.style.visibility = 'hidden';
      });
      await wait(1300);                                      // 让标注跟着新的角度落定，入场动画走完；自转每秒不到半度，不碍事
      await page.screenshot({ path: path.join(root, 'out', 'og', 'shots', 'home.png') });
      console.log('home');
      await page.close();
    }

    // ---- compose: 在 og.html 的版式里把实拍拼成一张
    if (mode === 'compose' || mode === 'all') {
      const names = [...CITY_IDS, 'home'].filter(want);
      for (const name of names) {
        const page = await browser.newPage({ viewport: { width: W, height: H } });
        await page.goto(`http://127.0.0.1:${PORT}/tools/review/og.html?city=${name}`);
        await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 30000 });
        await page.evaluate(() => document.fonts.ready);
        const file = path.join(root, 'app', 'og', `${name}.png`);
        await page.screenshot({ path: file });
        console.log(`app/og/${name}.png`);
        await page.close();
      }
    }
  } catch (error) {
    console.error(String(error.stack || error.message).split('\n').slice(0, 3).join(' '));
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})();
