// What the airports show once the page flies to them: the runway's own asphalt under a threshold with
// its paint (the piano keys, the number, the yellow taxiway beside it), and a plane or three alive
// around the field. Usage: NODE_PATH="$(npm root -g)" node tools/tests/airports.cjs [city]
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

const root = path.resolve(__dirname, '../..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5397;
const CITY = process.argv[2] || 'hz';

const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  const server = spawn('node', [path.join(root, 'serve.mjs')], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 50; i++) {
      try { if ((await fetch(`http://127.0.0.1:${PORT}/${CITY}`)).ok) break; } catch { /* not up yet */ }
      await wait(200);
    }
    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto(`http://127.0.0.1:${PORT}/${CITY}?ui=off`);
    await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 60000 });

    // the runway paint's colours (road_mark, taxi_yellow) and the airfield's own (runway_asphalt), at
    // every ramp step, as the page makes them
    const colours = await page.evaluate(async () => {
      const { rampOf, channels } = await import('/src/style/core.js');
      const palette = (await fetch('/palette.json').then(r => r.json())).colours;
      const set = [];
      for (const name of ['road_mark', 'taxi_yellow', 'runway_asphalt', 'taxiway_asphalt', 'apron_concrete']) {
        for (const packed of rampOf(palette[name])) set.push(channels(packed).join(','));
      }
      return set;
    });

    const airports = await page.evaluate(() => window.__city.landmarks.filter(l => l.plan).map(l => l.id));
    check(airports.length > 0, `${CITY}: the city has an airport in its landmarks (${airports.length})`);

    for (const id of airports) {
      const report = await page.evaluate(async ({ id, colours }) => {
        const app = window.__city;
        app.freeze(true);
        app.renderer.cloud = 0;
        app.setTime('noon');
        app.camera.yaw = 0;
        app.flyTo(id, 0);
        await new Promise(r => { const t = setInterval(() => { if (!app.flying()) { clearInterval(t); r(); } }, 100); });
        await app.settle(30000);
        const lm = app.landmarks.find(l => l.id === id);
        const plan = lm.plan;
        const read = () => {
          app.renderOnce();
          const gl = app.gl, W = app.renderer.W, H = app.renderer.H;
          const px = new Uint8Array(W * H * 4);
          gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
          const own = new Set(colours);
          let hit = 0;
          for (let k = 0; k < px.length; k += 4) if (own.has(`${px[k]},${px[k + 1]},${px[k + 2]}`)) hit++;
          return hit;
        };
        const whole = read();
        // the middle of the first runway, close: its asphalt and its centre line
        const r = plan.runways[0];
        const cam = app.camera;
        cam.x = (r.a[0] + r.b[0]) / 2; cam.y = (r.a[1] + r.b[1]) / 2;
        cam.scale = Math.max(1.4, Math.min(2.6, 900 / r.length * 6));
        cam.pitch = 1.2;
        await app.settle(30000);
        const strip = read();
        // a threshold, closer still: piano keys and the number
        cam.x = r.a[0]; cam.y = r.a[1];
        cam.scale = 2.4;
        await app.settle(30000);
        const threshold = read();
        // the planes: parked at the stands by the terminal, which can sit kilometres from the threshold
        // this view is at — the camera goes to the field's own middle to count them
        cam.x = plan.centre[0]; cam.y = plan.centre[1];
        cam.scale = 1.2;
        await app.settle(30000);
        app.renderOnce();
        const planes = app.renderer.planes.count;
        return { whole, strip, threshold, planes, runways: plan.runways.length, title: lm.title };
      }, { id, colours });
      console.log(`${id} ${report.title}: runways ${report.runways}, paint+asphalt px whole ${report.whole}, mid-strip ${report.strip}, threshold ${report.threshold}, planes ${report.planes}`);
      check(report.strip > 400, `${id}: the runway's own asphalt and paint show at its middle (${report.strip}px)`);
      check(report.threshold > 300, `${id}: the threshold wears its paint (${report.threshold}px)`);
      check(report.planes > 0, `${id}: a plane is alive around the field (${report.planes})`);
    }
    check(errors.length === 0, `no page errors (${errors.slice(0, 3).join(' | ')})`);
  } catch (error) {
    failures.push(String(error.stack || error.message).split('\n').slice(0, 3).join(' '));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  if (failures.length) {
    console.log('AIRPORTS FAILED');
    failures.forEach(message => console.log('  -', message));
    process.exitCode = 1;
  } else {
    console.log('airports OK');
  }
})();
