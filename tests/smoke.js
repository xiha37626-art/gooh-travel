/* v1.3.0 jsdom 冒烟测试：建行程 / 单城市生成 / 多城市生成 / 选景点 / 记账 / 行李 /
   搜索县城 / 未知地名建行程 / v1.2.1 旧数据迁移。要求：全部通过，零 console 错误。
   用法：node tests/smoke.js */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'www', 'index.html'), 'utf8');
const citiesJs = fs.readFileSync(path.join(ROOT, 'www', 'cities.js'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'www', 'app.js'), 'utf8');

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; failures.push(name); console.log('FAIL  ' + name + (extra ? ' — ' + extra : '')); }
}

function makeDom(seed) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push('jsdomError: ' + (e && e.message)));
  vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
  const dom = new JSDOM(html, {
    url: 'http://localhost/', runScripts: 'outside-only',
    pretendToBeVisual: true, virtualConsole: vc
  });
  const w = dom.window;
  w.confirm = () => true;
  w.scrollTo = () => {}; /* jsdom 未实现 scrollTo，真实浏览器有 */
  w.alert = () => {};
  if (seed) w.localStorage.setItem('gooh-travel-v1', JSON.stringify(seed));
  /* 注意：真实浏览器里 <script> 顶层 var 会挂到 window；w.eval 在严格模式下不会，所以去掉严格模式标记再 eval */
  w.eval(citiesJs.replace("'use strict';", ''));
  w.eval(appJs.replace("'use strict';", ''));
  return { dom, w, errors };
}

function setInput(w, el, value, evType) {
  el.value = value;
  el.dispatchEvent(new w.Event(evType || 'input', { bubbles: true }));
}
function click(w, el) { el.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); }

/* ---------- 实例 A：全新安装 ---------- */
{
  const { w, errors } = makeDom(null);
  const d = w.document;

  check('启动无 console 错误', errors.length === 0, errors.slice(0, 3).join(' | '));
  check('顶栏标题完整', d.querySelector('header h1') && d.querySelector('header h1').textContent === '旅行行程规划');
  check('新建按钮在屏内', !!d.getElementById('btn-new-trip'));
  check('狗狗 logo 已去掉', !d.body.innerHTML.includes('🐶'));
  check('指南针 logo 已换上', !!d.querySelector('.logo-svg svg'));
  check('城市库加载：1745 个地名', w.CITY_NAMES.length >= 1700, 'got ' + w.CITY_NAMES.length);
  check('搜索支持拼音首字母 bj→北京', w.searchCities('bj', 5).some(r => r.name === '北京'));
  check('搜索支持拼音 cq→重庆', w.searchCities('cq', 5).some(r => r.name === '重庆'));
  check('搜索支持县城汉字 乌镇', w.searchCities('乌镇', 5).some(r => r.name === '乌镇'));
  check('搜索支持县城拼音 pingyao→平遥', w.searchCities('pingyao', 5).some(r => r.name === '平遥'));
  check('未知地名解析为通用推荐', w.resolveCity('火星').generic === true && w.resolveCity('火星').name === '火星');
  check('重点城市 45 个有攻略', w.POPULAR_CITIES.length === 45 && !!w.cityExtra('成都'));
  check('地点详情四块信息齐全', (() => { const x = w.spotDetail('北京', '故宫'); return x && x.open && x.ticket && x.book && x.pitfall && x.best; })());

  /* 建行程：北京 3 天 */
  w.openNewTrip();
  const nameInput = d.querySelector('#f-city-list .city-name');
  setInput(w, nameInput, '北京', 'change');
  setInput(w, d.getElementById('f-start'), '2026-12-20', 'change');
  click(w, d.getElementById('btn-trip-save'));
  check('新建单城市行程成功', w.store.trips.length === 1, 'trips=' + w.store.trips.length);
  const tripId = w.store.trips[0].id;
  check('详情页打开', d.getElementById('view-detail').classList.contains('active'));
  check('城市攻略折叠卡已渲染', !!d.querySelector('.guide-card'));

  /* AI 问答生成 */
  w.openAiQuiz();
  check('AI 问答弹层打开', d.getElementById('sheet-quiz').classList.contains('open'));
  click(w, d.getElementById('btn-quiz-submit'));
  const t1 = w.getTrip(tripId);
  check('AI 生成行程点 > 0', (t1.stops || []).length > 0, 'stops=' + (t1.stops || []).length);
  check('AI 结果三段式已生成', !!w.state.aiResult && w.state.aiResult.rows.length === 6 && w.state.aiResult.total > 0);
  w.switchTab('tools');
  check('预算表已渲染', d.getElementById('ai-result').innerHTML.includes('预算表'));
  check('当日概览已渲染', (() => { w.switchTab('plan'); return d.getElementById('timeline').innerHTML.includes('day-overview'); })());

  /* 记账 */
  w.switchTab('expense');
  click(w, d.getElementById('btn-add-expense'));
  setInput(w, d.getElementById('e-amount'), '128');
  click(w, d.getElementById('btn-expense-save'));
  check('记账成功', w.getTrip(tripId).expenses.length === 1 && w.getTrip(tripId).expenses[0].amount === 128);

  /* 行李 */
  w.switchTab('packing');
  click(w, d.getElementById('btn-pack-preset'));
  check('行李预设加入', w.getTrip(tripId).packing.length > 10, 'items=' + w.getTrip(tripId).packing.length);

  /* 地点详情弹层 */
  w.openSpotDetail('北京', '故宫');
  check('地点详情弹层打开且有四块信息', d.getElementById('sheet-spot').classList.contains('open') && d.getElementById('spot-detail-body').innerHTML.includes('避坑提醒'));
  check('地点详情有导航与收藏按钮', !!d.getElementById('btn-spot-nav') && !!d.getElementById('btn-spot-wish'));

  /* v1.3.1：弹层滚动锁定（计数归零才解锁） */
  check('弹层打开锁定背景滚动', d.body.classList.contains('sheet-locked') && w.sheetLockCount >= 1, 'count=' + w.sheetLockCount);
  w.openSheet('sheet-nav');
  check('双弹层叠加计数为 2', w.sheetLockCount === 2, 'count=' + w.sheetLockCount);
  w.closeSheet('sheet-nav');
  check('关一层仍锁定', w.sheetLockCount === 1 && d.body.classList.contains('sheet-locked'));
  w.closeSheet('sheet-spot');
  check('全部关闭后解锁', w.sheetLockCount === 0 && !d.body.classList.contains('sheet-locked'));

  /* v1.3.1：想去清单 */
  check('想去清单默认空数组', Array.isArray(w.store.wishlist) && w.store.wishlist.length === 0);
  w.toggleWishlist('北京', '故宫');
  check('收藏进想去清单', w.isWishlisted('北京', '故宫') && w.store.wishlist.length === 1);
  w.toggleWishlist('北京', '故宫');
  check('再点取消收藏', !w.isWishlisted('北京', '故宫') && w.store.wishlist.length === 0);

  /* v1.3.1：预算管家（分类映射 + 预算 vs 实际） */
  check('记账分类映射 餐饮/美食→餐饮', w.mapExpenseCat('美食') === '餐饮' && w.mapExpenseCat('景点') === '门票' && w.mapExpenseCat('购物') === '其他');
  w.switchTab('expense');
  check('预算区已渲染', !!d.getElementById('budget-box') && d.getElementById('budget-box').innerHTML.includes('预算管家'));
  d.getElementById('budget-2').value = '500'; /* 餐饮预算 */
  w.saveBudget();
  check('预算保存到 trip.budget', w.getTrip(tripId).budget['餐饮'] === 500);
  check('预算对比显示结余', d.getElementById('budget-box').innerHTML.includes('结余'));

  /* v1.3.1：导航链接（高德/百度/网页版） */
  check('导航链接含高德与百度 scheme', (() => { const u = w.navUrls(39.9163, 116.3972, '故宫'); return u.amap.indexOf('amapuri://') === 0 && u.baidu.indexOf('baidumap://') === 0 && u.web.indexOf('https://uri.amap.com/navigation') === 0; })());
  w.openNavSheet('故宫', 39.9163, 116.3972);
  check('导航选择弹层打开', d.getElementById('sheet-nav').classList.contains('open'));
  w.closeSheet('sheet-nav');

  /* v1.3.1：定位出发估算（haversine + 分段耗时，均为估算） */
  check('出发估算：上海→北京按飞机', (() => { const t = w.originEstimateText(31.23, 121.47, '北京'); return t && t.indexOf('飞机') > -1 && t.indexOf('估算') > -1; })());
  check('出发估算：同城按分钟', (() => { const t = w.originEstimateText(39.90, 116.41, '北京'); return t && t.indexOf('分钟') > -1; })());

  /* v1.3.1：天气回退 CLIMATE（数据文件未就绪时不报错；有 CLIMATE 时用气候参考） */
  w.CLIMATE = { '北京': { winter: { hi: 2, lo: -8, desc: '干冷晴朗' } } };
  check('气候参考回退可用', (() => { const c = w.climateFor('北京', '2026-12-20'); return c && c.source === 'climate' && c.desc === '干冷晴朗'; })());
  check('无 CLIMATE 数据时不报错', (() => { try { return w.climateFor('火星', '2026-12-20') === null; } catch (e) { return false; } })());
  check('酒店推荐有数据时渲染（HOTELS 已就绪）', w.hotelRecommendHtml('北京').indexOf('酒店推荐') > -1 && w.hotelRecommendHtml('北京').indexOf('参考价') > -1);
  check('酒店推荐无数据时回退为空', w.hotelRecommendHtml('火星') === '');
  check('景点详情 photo/guide 两行已渲染', d.getElementById('spot-detail-body').innerHTML.includes('拍照打卡点') && d.getElementById('spot-detail-body').innerHTML.includes('小攻略'));
  check('定位按钮与想去入口已渲染', !!d.getElementById('btn-pl-locate') && !!d.getElementById('nav-wish'));

  /* 多城市规划：西安 + 成都 */
  w.openPlanner();
  setInput(w, d.getElementById('pl-city-search'), '西安');
  const chipXa = d.querySelector('[data-chip="西安"]');
  check('规划页搜索到西安', !!chipXa);
  if (chipXa) click(w, chipXa);
  setInput(w, d.getElementById('pl-city-search'), '成都');
  const chipCd = d.querySelector('[data-chip="成都"]');
  if (chipCd) click(w, chipCd);
  check('规划页已选 2 城', w.planner.cities.length === 2, 'cities=' + w.planner.cities.length);
  check('时间轴已渲染（含交通段）', d.getElementById('pl-timeline').innerHTML.includes('tl-city') && d.getElementById('pl-timeline').innerHTML.includes('tl-seg'));
  check('推荐 Tab（景点/美食/打卡）已渲染', d.querySelectorAll('.rec-tab').length >= 3);
  click(w, d.getElementById('btn-pl-sort'));
  check('智能排序完成', d.getElementById('pl-sort-result').style.display !== 'none');
  /* 选一个美食 */
  const foodTab = d.querySelector('[data-rectab$="|food"]');
  if (foodTab) click(w, foodTab);
  const foodBtn = d.querySelector('[data-food]');
  if (foodBtn) click(w, foodBtn);
  click(w, d.getElementById('btn-pl-generate'));
  check('多城市生成行程成功', w.store.trips.length === 2, 'trips=' + w.store.trips.length);
  const t2 = w.store.trips[0];
  check('多城市行程含城际交通段', (t2.stops || []).some(s => s.seg), 'stops=' + (t2.stops || []).length);

  /* 未知地名建行程 */
  w.openNewTrip();
  const nameInput2 = d.querySelector('#f-city-list .city-name');
  setInput(w, nameInput2, '火星', 'change');
  click(w, d.getElementById('btn-trip-save'));
  const t3 = w.store.trips[0];
  check('未知地名也能建行程', !!t3 && t3.cities[0].name === '火星');
  check('未知地名行程标通用推荐', d.getElementById('trip-head').innerHTML.includes('通用推荐'));

  /* 县城建行程 */
  w.openNewTrip();
  const nameInput3 = d.querySelector('#f-city-list .city-name');
  setInput(w, nameInput3, '婺源', 'change');
  click(w, d.getElementById('btn-trip-save'));
  check('县城婺源能建行程', w.store.trips[0].cities[0].name === '婺源');

  check('全程零 console 错误', errors.length === 0, errors.slice(0, 5).join(' | '));
}

/* ---------- 实例 B：v1.2.1 旧数据迁移 ---------- */
{
  const legacy = { trips: [{
    id: 'old1', dest: '西安', start: '2026-12-10', end: '2026-12-12', people: 2,
    color: '#ff7a45', cover: 0,
    stops: [{ id: 's1', date: '2026-12-10', time: '09:00', place: '兵马俑', cat: '景点', no: '', note: '世界第八大奇迹', city: '西安' }],
    expenses: [{ id: 'e1', amount: 120, cat: '门票', payer: '我', note: '兵马俑', date: '2026-12-10' }],
    packing: [{ id: 'p1', name: '身份证', group: '证件', done: true }]
  }] };
  const { w, errors } = makeDom(legacy);
  const d = w.document;
  const t = w.getTrip('old1');
  check('旧数据迁移：行程保留', !!t && t.dest === '西安');
  check('旧数据迁移：cities 由 dest 补齐', Array.isArray(t.cities) && t.cities[0].name === '西安');
  check('旧数据迁移：行程点不丢', (t.stops || []).length === 1 && t.stops[0].place === '兵马俑');
  check('旧数据迁移：记账不丢', (t.expenses || []).length === 1 && t.expenses[0].amount === 120);
  check('旧数据迁移：行李不丢', (t.packing || []).length === 1 && t.packing[0].done === true);
  check('旧数据迁移：budget 默认空对象', !!t.budget && typeof t.budget === 'object');
  check('旧数据迁移：wishlist 默认空数组', Array.isArray(w.store.wishlist));
  w.openTrip('old1');
  check('旧行程能正常打开详情页', d.getElementById('view-detail').classList.contains('active'));
  check('旧数据实例零 console 错误', errors.length === 0, errors.slice(0, 3).join(' | '));
}

/* ---------- 实例 C：v1.3.1 补充（异步：天气失败回退；分享降级；心愿单加入行程；数据完整性） ---------- */
const asyncDone = (async () => {
  const { w, errors } = makeDom(null);
  const d = w.document;
  w.openNewTrip();
  const nameInput = d.querySelector('#f-city-list .city-name');
  setInput(w, nameInput, '北京', 'change');
  setInput(w, d.getElementById('f-start'), '2026-12-20', 'change');
  click(w, d.getElementById('btn-trip-save'));
  const tripId = w.store.trips[0].id;
  /* 天气：jsdom 无 fetch → Open-Meteo 请求失败，回退 CLIMATE 气候参考并标注来源 */
  const wres = await w.loadDayWeather(w.getTrip(tripId), '2026-12-20', '北京');
  check('天气失败回退到气候参考', !!wres && wres.source === 'climate', JSON.stringify(wres));
  check('天气芯片标注气候参考非实时', d.getElementById('day-weather').innerHTML.includes('气候参考，非实时预报'));
  /* 分享：jsdom 无 canvas 2d → toast 降级，不抛错 */
  check('分享海报 jsdom 下不报错', (() => { try { w.shareTripPoster(); return true; } catch (e) { return false; } })());
  /* 心愿单：收藏 → 加入行程 → 持久化 */
  w.toggleWishlist('北京', '故宫');
  check('心愿单收藏后可加入行程', w.isWishlisted('北京', '故宫'));
  const before = w.getTrip(tripId).stops.length;
  w.addWishlistToTrip(tripId, '北京', '故宫');
  check('心愿单加入行程', w.getTrip(tripId).stops.length === before + 1 && w.getTrip(tripId).stops.some(s => s.place === '故宫'));
  check('心愿单加入行程后持久化', JSON.parse(w.localStorage.getItem('gooh-travel-v1')).trips[0].stops.some(s => s.place === '故宫'));
  /* 数据完整性（数据同事成果） */
  check('SPOT_DETAIL ≥300 条且“以现场为准”≤10 条', Object.keys(w.SPOT_DETAIL).length >= 300 && (JSON.stringify(w.SPOT_DETAIL).match(/以现场为准/g) || []).length <= 10, 'count=' + Object.keys(w.SPOT_DETAIL).length);
  check('SPOT_DETAIL 覆盖全部 45 城在库景点', w.POPULAR_CITIES.every(function (c) { return (w.CITY_DB[c].spots || []).every(function (s) { return !!w.SPOT_DETAIL[s[0]]; }); }));
  check('HOTELS/CLIMATE 各 45 城', Object.keys(w.HOTELS).length === 45 && Object.keys(w.CLIMATE).length === 45);
  check('补充实例零 console 错误（除 jsdom 无 canvas 的已知提示）',
    errors.filter(e => e.indexOf('getContext') === -1 && e.indexOf('canvas') === -1).length === 0,
    errors.slice(0, 3).join(' | '));
})();

/* ---------- 实例 D：v1.3.2 景点联网查询（mock fetch；独立 localStorage key） ---------- */
const asyncDone2 = (async () => {
  const { w, errors } = makeDom(null);
  const d = w.document;
  let fetchCalls = 0;
  function okJson(obj) { return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.resolve(obj); } }); }
  function mockFetchOk(url) {
    fetchCalls++;
    if (String(url).indexOf('nominatim') > -1) return okJson([{ display_name: '什刹海, 西城区, 北京市, 中国', type: 'water', lat: '39.94', lon: '116.39' }]);
    if (String(url).indexOf('wikipedia') > -1) return okJson({ type: 'standard', title: '什刹海', extract: '什刹海是北京市西城区的一个湖泊，周围有许多胡同和酒吧。' });
    return Promise.reject(new Error('unexpected url ' + url));
  }
  w.fetch = mockFetchOk;
  /* 本地有详情的新增景点同步展示 */
  w.openSpotDetail('北京', '南锣鼓巷');
  check('新增本地详情同步展示（南锣鼓巷）', d.getElementById('spot-detail-body').innerHTML.includes('避坑提醒'));
  w.closeSheet('sheet-spot');
  /* 本地无详情：先显示查询中，再出联网结果 */
  const p1 = w.openSpotDetail('北京', '什刹海');
  check('无本地详情先显示“正在联网查询…”', d.getElementById('spot-detail-body').innerHTML.includes('正在联网查询'));
  await p1;
  const body1 = d.getElementById('spot-detail-body').innerHTML;
  check('联网查询展示维基简介', body1.includes('什刹海是北京市西城区的一个湖泊'));
  check('联网查询标注来源', body1.includes('来源：维基百科 / OpenStreetMap'));
  check('联网查询展示 Nominatim 地址', body1.includes('西城区'));
  check('联网查询票价/开放时间写未查询到不编造', body1.includes('未查询到'));
  check('联网查询调了两个源', fetchCalls === 2, 'calls=' + fetchCalls);
  const cacheRaw = w.localStorage.getItem('gooh-travel-spot-online-v1');
  check('联网结果缓存到独立 key', !!cacheRaw && cacheRaw.indexOf('北京|什刹海') > -1);
  check('行程数据 key 未被查询缓存污染', (w.localStorage.getItem('gooh-travel-v1') || '').indexOf('什刹海') === -1);
  /* 缓存命中不再请求 */
  fetchCalls = 0;
  w.openSpotDetail('北京', '什刹海');
  check('缓存命中不再发请求', fetchCalls === 0, 'calls=' + fetchCalls);
  check('缓存命中直接展示简介', d.getElementById('spot-detail-body').innerHTML.includes('什刹海是北京市西城区的一个湖泊'));
  w.closeSheet('sheet-spot');
  /* 维基失败、Nominatim 成功：部分成功仍展示 */
  w.fetch = function (url) {
    fetchCalls++;
    if (String(url).indexOf('nominatim') > -1) return okJson([{ display_name: '前海, 西城区, 北京市, 中国', type: 'water', lat: '39.94', lon: '116.38' }]);
    return Promise.resolve({ ok: false, status: 404, json: function () { return Promise.resolve({}); } });
  };
  fetchCalls = 0;
  await w.openSpotDetail('北京', '前海');
  const body2 = d.getElementById('spot-detail-body').innerHTML;
  check('单源成功仍展示（仅 OpenStreetMap）', body2.includes('来源：OpenStreetMap') && body2.includes('前海, 西城区'));
  check('单源成功时简介写未查询到', body2.includes('未查询到简介'));
  w.closeSheet('sheet-spot');
  /* 全部源失败：显示重试入口，绝不空白 */
  w.fetch = function () { fetchCalls++; return Promise.reject(new Error('offline')); };
  fetchCalls = 0;
  await w.openSpotDetail('北京', '后海');
  const body3 = d.getElementById('spot-detail-body').innerHTML;
  check('全部失败显示重试入口', body3.includes('暂时查不到') && !!d.getElementById('btn-spot-retry'));
  check('全部失败仍有导航/收藏按钮', !!d.getElementById('btn-spot-nav') && !!d.getElementById('btn-spot-wish'));
  check('全部失败时发过请求', fetchCalls === 2, 'calls=' + fetchCalls);
  /* 点重试：恢复网络后成功展示并缓存 */
  w.fetch = mockFetchOk;
  fetchCalls = 0;
  click(w, d.getElementById('btn-spot-retry'));
  await new Promise(function (r) { setTimeout(r, 50); });
  check('点重试后成功展示', d.getElementById('spot-detail-body').innerHTML.includes('什刹海是北京市西城区的一个湖泊'));
  check('重试成功后写入缓存', (w.localStorage.getItem('gooh-travel-spot-online-v1') || '').indexOf('北京|后海') > -1);
  check('联网查询实例零 console 错误', errors.length === 0, errors.slice(0, 3).join(' | '));
})();

Promise.all([asyncDone, asyncDone2]).then(() => {
console.log('\n通过 ' + pass + ' / ' + (pass + fail) + '，失败 ' + fail + ' 项' + (fail ? '：' + failures.join('；') : ''));
process.exit(fail ? 1 : 0);
});
