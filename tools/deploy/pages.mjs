// 每个城市页面自己的 <head>。页面本来只有一个 app/index.html（wrangler 的 single-page-application 回落，
// /hz/ 也回到它），可搜索和分享认的是各地址自己的标题、描述与 OG 图，所以每座城生成一份带头部的拷贝，
// 放在 app/<id>/index.html——线上 /hz/ 由 Workers 的 auto-trailing-slash 直接发它，正文与首页一字不差。
// 首页（app/index.html）的头部是手写的样板：这里的活是照它的样子，把标题、描述、canonical、og:* 换成
// tools/deploy/seo.json 里那座城的。OG 图本身由 tools/review/og.cjs 烘在 app/og/ 下。
//
// Usage: node tools/deploy/pages.mjs
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { ROOT, ids } from './manifest.mjs';

const seo = JSON.parse(readFileSync(join(ROOT, 'tools', 'deploy', 'seo.json'), 'utf8'));
const page = readFileSync(join(ROOT, 'app', 'index.html'), 'utf8');

const swap = (html, pattern, value, what) => {
  if (!pattern.test(html)) throw new Error(`首页的 <head> 里找不到${what}；pages.mjs 照着它的样子生成城页，样板变了这里要跟着改`);
  return html.replace(pattern, (whole, before, after) => before + value + after);
};
// 首页的标题和描述手写两处（<head> 里和 seo.json 里），对不上了就停：城页的文案是从 seo.json 来的
const homeTitle = page.match(/<title>([^<]*)<\/title>/)?.[1];
const homeSaid = page.match(/name="description" content="([^"]*)"/)?.[1];
if (homeTitle !== seo.home.title) throw new Error(`app/index.html 的 <title> 和 seo.json 里的对不上：${homeTitle}`);
if (homeSaid !== seo.home.description) throw new Error(`app/index.html 的 description 和 seo.json 里的对不上`);

for (const id of ids(ROOT)) {
  const city = seo.cities[id];
  if (!city) throw new Error(`seo.json 里没有 ${id} 的文案`);
  const url = `https://city.xiaowenz.com/${id}/`;
  let html = page;
  html = swap(html, /(<title>)[^<]*(<\/title>)/, `${city.title} — 像素城市`, '标题');
  html = swap(html, /(name="description" content=")[^"]*(")/, city.description, '描述');
  html = swap(html, /(rel="canonical" href=")[^"]*(")/, url, 'canonical');
  html = swap(html, /(property="og:title" content=")[^"]*(")/, city.title, 'og:title');
  html = swap(html, /(property="og:description" content=")[^"]*(")/, city.description, 'og:description');
  html = swap(html, /(property="og:url" content=")[^"]*(")/, url, 'og:url');
  html = swap(html, /(property="og:image" content=")[^"]*(")/, `https://city.xiaowenz.com/og/${id}.png`, 'og:image');
  mkdirSync(join(ROOT, 'app', id), { recursive: true });
  writeFileSync(join(ROOT, 'app', id, 'index.html'), html);
  console.log(`${id}  ${city.title}`);
}
if (!existsSync(join(ROOT, 'app', 'og'))) console.log('注意：app/og/ 还没有分享图，先跑 tools/review/og.cjs');
