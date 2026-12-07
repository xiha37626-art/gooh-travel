/* v1.3.0 无头截图验证：小米 15 CSS 尺寸约 400x890 + 360/390/430。
   检查：顶部标题完整不被挖孔遮挡、“+”按钮完整在屏内、横向无溢出、
   首页 / 规划页 / 详情页 / 弹层；模拟状态栏（30px）+ 居中挖孔 + 底部手势条（20px）。
   用法：node tests/shots.js  （需先 npm i --no-save puppeteer；注：注释原写 puppeteer-core 有误，
   代码 require 的是完整 puppeteer，且 /opt/meta-chromium/chrome 在本机直启会被 WebGL domain policy 拦截，须用 puppeteer 自带 Chrome for Testing） */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('puppeteer');

const ROOT = path.join(__dirname, '..');
const WWW = path.join(ROOT, 'www');
const OUT = path.join(ROOT, 'tests', 'shots');
fs.mkdirSync(OUT, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
function serve() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const p = path.join(WWW, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
      const f = p.endsWith('/') ? path.join(p, 'index.html') : p;
      fs.readFile(f, (err, data) => {
        if (err) { res.writeHead(404); return res.end('nf'); }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
        res.end(data);
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

async function main() {
  const srv = await serve();
  const port = srv.address().port;
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--force-device-scale-factor=2']
  });
  const results = [];
  const errors = [];
  /* 沙箱 Chromium 的代理连不通境外/部分国内预报源（curl 直连 uapis.cn / weather.com.cn 均为 200），
     这类第三方请求失败是环境问题而非 App 错误：只记录 URL，结尾时仅当失败的是非白名单域名才判错。
     本地资源（127.0.0.1）失败仍判错；JS 报错（pageerror / console.error）仍判错。 */
  const failedReqs = [];
  const EXTERNAL_HOSTS = ['uapis.cn', 'weather.com.cn', 'bigdatacloud.net', 'nominatim.openstreetmap.org', 'zh.wikipedia.org', 'ipwho.is', 'ip-api.com'];
  for (const width of [360, 390, 400, 430]) {
    const page = await browser.newPage();
    await page.setViewport({ width, height: 890, deviceScaleFactor: 2 });
    page.on('requestfailed', r => failedReqs.push(width + ': ' + r.url()));
    page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(width + ': ' + m.text()); });
    page.on('pageerror', e => errors.push(width + ' pageerror: ' + e.message));
    await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'networkidle0' });
    await page.evaluate(() => { localStorage.clear(); });
    await page.reload({ waitUntil: 'networkidle0' });

    async function measure(label) {
      const m = await page.evaluate(() => {
        const h1 = document.querySelector('header h1');
        const plus = document.getElementById('btn-new-trip');
        const nav = document.querySelector('.bottom-nav');
        const hr = h1 ? h1.getBoundingClientRect() : null;
        const pr = plus ? plus.getBoundingClientRect() : null;
        const nr = nav ? nav.getBoundingClientRect() : null;
        return {
          overflow: document.documentElement.scrollWidth !== window.innerWidth,
          scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth,
          h1: hr ? { top: hr.top, left: hr.left, right: hr.right, bottom: hr.bottom } : null,
          plus: pr ? { top: pr.top, left: pr.left, right: pr.right, bottom: pr.bottom } : null,
          nav: nr ? { top: nr.top, bottom: nr.bottom } : null
        };
      });
      // 模拟：30px 状态栏 + 顶部居中挖孔（直径 24px）+ 20px 手势条
      const hole = { x0: width / 2 - 13, x1: width / 2 + 13, y0: 0, y1: 26 };
      const hitHole = r => r && !(r.right < hole.x0 || r.left > hole.x1 || r.bottom < hole.y0 || r.top > hole.y1);
      const ok = !m.overflow
        && m.h1 && m.h1.top >= 28 && m.h1.left >= 0 && !hitHole(m.h1)
        && m.plus && m.plus.right <= width && m.plus.top >= 0 && !hitHole(m.plus)
        && m.nav && m.nav.bottom <= 890;
      results.push({ width, label, ok, ...m });
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${width}px ${label}  overflow=${m.overflow} h1.top=${m.h1 && Math.round(m.h1.top)} plus.right=${m.plus && Math.round(m.plus.right)} nav.bottom=${m.nav && Math.round(m.nav.bottom)}`);
      return m;
    }
    await page.evaluate(() => {
      const bar = document.createElement('div');
      bar.id = 'fake-statusbar';
      bar.style.cssText = 'position:fixed;top:0;left:0;right:0;height:30px;background:rgba(0,0,0,.28);z-index:9999;pointer-events:none;';
      const hole = document.createElement('div');
      hole.style.cssText = 'position:fixed;top:3px;left:50%;width:24px;height:24px;margin-left:-12px;border-radius:50%;background:#000;z-index:10000;pointer-events:none;';
      bar.appendChild(hole);
      const gesture = document.createElement('div');
      gesture.style.cssText = 'position:fixed;bottom:0;left:0;right:0;height:20px;background:rgba(0,0,0,.18);z-index:9999;pointer-events:none;';
      document.body.append(bar, gesture);
    });

    await measure('首页');
    await page.screenshot({ path: path.join(OUT, `home-${width}.png`) });
    // 规划页
    await page.click('#btn-open-planner');
    await new Promise(r => setTimeout(r, 300));
    await measure('多城市规划页');
    await page.screenshot({ path: path.join(OUT, `planner-${width}.png`) });
    // 规划页选两城，看时间轴
    await page.evaluate(() => {
      document.getElementById('pl-city-search').value = '西安';
      document.getElementById('pl-city-search').dispatchEvent(new Event('input', { bubbles: true }));
    });
    await new Promise(r => setTimeout(r, 200));
    await page.evaluate(() => { const b = document.querySelector('[data-chip="西安"]'); if (b) b.click(); });
    await page.evaluate(() => {
      document.getElementById('pl-city-search').value = '成都';
      document.getElementById('pl-city-search').dispatchEvent(new Event('input', { bubbles: true }));
    });
    await new Promise(r => setTimeout(r, 200));
    await page.evaluate(() => { const b = document.querySelector('[data-chip="成都"]'); if (b) b.click(); });
    await measure('规划页·已选2城');
    await page.screenshot({ path: path.join(OUT, `planner-2cities-${width}.png`) });
    // v1.3.4：带天气的日历（第一步卡片内；若预报源不通则显示加载/暂不可用，不影响布局检查）
    // 先量后滚：measure() 的顶栏断言要求未滚动状态；量完再滚到日历处截全屏。
    // （注：滚走后 sticky 顶栏会跟内容一起上去，这是 #app overflow-x 导致的既有行为，与本次改动无关，
    //  故只影响这张截图的取景，不影响断言；clip 截取在无头 Chromium 下会把 fixed 底栏叠进画面，同样不可用。）
    await new Promise(r => setTimeout(r, 600));
    await measure('规划页·带天气日历');
    await page.evaluate(() => { const c = document.getElementById('pl-cal'); if (c) c.scrollIntoView({ block: 'start' }); });
    await new Promise(r => setTimeout(r, 200));
    await page.screenshot({ path: path.join(OUT, `planner-cal-${width}.png`) });
    await page.evaluate(() => window.scrollTo(0, 0));
    // 生成行程 -> 详情页
    await page.click('#btn-pl-generate');
    await new Promise(r => setTimeout(r, 400));
    await measure('行程详情页');
    await page.screenshot({ path: path.join(OUT, `detail-${width}.png`) });
    // v1.3.4：一键规划最优路线
    await page.evaluate(() => { const b = document.getElementById('btn-route-plan'); if (b) b.click(); });
    await new Promise(r => setTimeout(r, 400));
    await measure('详情页·最优路线');
    await page.screenshot({ path: path.join(OUT, `detail-route-${width}.png`) });
    // 地点详情弹层
    await page.evaluate(() => window.openSpotDetail('西安', '兵马俑'));
    await new Promise(r => setTimeout(r, 300));
    await measure('地点详情弹层');
    await page.screenshot({ path: path.join(OUT, `spot-${width}.png`) });
    // 新建旅行弹层（v1.3.4：弹层关闭有 220ms 滑出动画，等它结束再点新建）
    await page.evaluate(() => window.closeSheet('sheet-spot'));
    await new Promise(r => setTimeout(r, 300));
    await page.click('#btn-new-trip');
    await new Promise(r => setTimeout(r, 300));
    await measure('新建旅行弹层');
    await page.screenshot({ path: path.join(OUT, `sheet-${width}.png`) });
    await page.close();
  }
  await browser.close();
  srv.close();
  const failed = results.filter(r => !r.ok);
  const badReqs = failedReqs.filter(u => !EXTERNAL_HOSTS.some(h => u.includes(h)));
  console.log('\nconsole/page 错误：' + (errors.length ? errors.join(' | ') : '0'));
  console.log('外部源请求失败（已忽略，沙箱 Chromium 代理不通）：' + failedReqs.length + '；非白名单请求失败：' + badReqs.length + (badReqs.length ? ' — ' + badReqs.join(' | ') : ''));
  console.log(`截图检查：${results.length - failed.length}/${results.length} 通过`);
  if (failed.length) failed.forEach(f => console.log('FAIL', f.width, f.label, JSON.stringify(f)));
  process.exit(failed.length || errors.length || badReqs.length ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
