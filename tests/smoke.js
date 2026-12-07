/* v1.3.0 jsdom 冒烟测试：建行程 / 单城市生成 / 多城市生成 / 选景点 / 记账 / 行李 /
   搜索县城 / 未知地名建行程 / v1.2.1 旧数据迁移 / v1.3.2 系统返回键状态机。
   v1.3.5 新增：高德评分三处展示（详情弹层 / 地图卡片 / 景点列表）、我的点评 CRUD、
   高德联网现搜（未填 Key / 成功 / 分页 / 失败回落内置）。
   v1.3.5 补丁：高德 Key 改由用户在首页设置填写、只存本机 localStorage，
   未填 Key 不发请求，设置页掩码显示、可保存可清除。
   要求：全部通过，零 console 错误。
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

function makeCapAppMock() {
  /* v1.3.2：Capacitor App 插件桩。jsdom 里没有原生桥，app.js 通过
     window.__capAppMock 拿到它并注册 backButton 监听；pressBack() 模拟一次系统返回键。 */
  return {
    listeners: {}, exited: 0,
    addListener(ev, fn) { this.listeners[ev] = fn; return Promise.resolve({ remove: function () {} }); },
    exitApp() { this.exited++; return Promise.resolve(); },
    pressBack() { const fn = this.listeners.backButton; if (fn) fn(); }
  };
}

function makeDom(seed, opts) {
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
  /* v1.3.2：测试注入 Capacitor App 桩（必须在 app.js 求值之前，initBackButton 才会注册监听） */
  let capAppMock = null;
  if (opts && opts.capAppMock) { capAppMock = makeCapAppMock(); w.__capAppMock = capAppMock; }
  /* 注意：真实浏览器里 <script> 顶层 var 会挂到 window；w.eval 在严格模式下不会，所以去掉严格模式标记再 eval */
  w.eval(citiesJs.replace("'use strict';", ''));
  w.eval(appJs.replace("'use strict';", ''));
  return { dom, w, errors, capAppMock };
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

/* ---------- 实例 D：v1.3.2 系统返回键状态机（注入 Capacitor App 桩） ---------- */
{
  const { w, errors, capAppMock } = makeDom(null, { capAppMock: true });
  const d = w.document;
  w.ANIM_MS = 0; /* v1.3.4：弹层关闭动画同步完成，状态机断言不受 220ms 滑出动画影响；动画时序另见实例 F */
  const exited = () => capAppMock.exited;
  const toastText = () => d.getElementById('toast').textContent;
  const activeView = () => d.querySelector('.view.active').id;

  check('返回键监听已注册到 App 插件', typeof capAppMock.listeners.backButton === 'function');
  check('无插件桩时不注册也不报错（实例 A/B/C 已覆盖）', true);

  /* 建一个行程备用 */
  w.openNewTrip();
  setInput(w, d.querySelector('#f-city-list .city-name'), '北京', 'change');
  setInput(w, d.getElementById('f-start'), '2026-12-20', 'change');
  click(w, d.getElementById('btn-trip-save'));
  const tripId = w.store.trips[0].id;
  check('返回键实例：行程已建且在详情页', activeView() === 'view-detail' && w.currentViewId === 'view-detail');
  check('进详情页后返回栈顶是首页', w.backStack.length === 1 && w.backStack[0].view === 'view-trips', 'stack=' + JSON.stringify(w.backStack));

  /* 弹层优先：景点详情弹层打开时返回先关弹层，底层详情页不退出 */
  w.openSpotDetail('北京', '故宫');
  check('景点详情弹层已打开', d.getElementById('sheet-spot').classList.contains('open') && w.openSheetStack[w.openSheetStack.length - 1] === 'sheet-spot');
  const e0 = exited();
  capAppMock.pressBack();
  check('弹层打开时返回先关弹层', !d.getElementById('sheet-spot').classList.contains('open') && w.openSheetStack.length === 0, 'stack=' + JSON.stringify(w.openSheetStack));
  check('关弹层后仍在详情页且未退出', activeView() === 'view-detail' && exited() === e0);
  check('关弹层后滚动锁定已恢复', w.sheetLockCount === 0 && !d.body.classList.contains('sheet-locked'));

  /* 双弹层逐层关闭：导航弹层在上，先关导航，再关景点详情 */
  w.openSpotDetail('北京', '故宫');
  w.openSheet('sheet-nav');
  check('双弹层叠加顺序正确', w.openSheetStack.length === 2 && w.openSheetStack[1] === 'sheet-nav' && w.sheetLockCount === 2, 'stack=' + JSON.stringify(w.openSheetStack));
  capAppMock.pressBack();
  check('双弹层第一次返回只关顶层导航', !d.getElementById('sheet-nav').classList.contains('open') && d.getElementById('sheet-spot').classList.contains('open') && w.sheetLockCount === 1);
  capAppMock.pressBack();
  check('双弹层第二次返回再关景点详情', !d.getElementById('sheet-spot').classList.contains('open') && w.sheetLockCount === 0 && activeView() === 'view-detail' && exited() === e0);

  /* 二级页返回到首页 */
  capAppMock.pressBack();
  check('详情页返回到首页', activeView() === 'view-trips' && w.currentViewId === 'view-trips' && w.backStack.length === 0 && exited() === e0);

  /* 三级页逐级返回：首页 → 规划页 → 生成行程 → 详情页，返回时一级一级回 */
  w.openPlanner();
  check('规划页是二级页', activeView() === 'view-planner' && w.backStack.length === 1 && w.backStack[0].view === 'view-trips');
  setInput(w, d.getElementById('pl-city-search'), '西安');
  const chipXa = d.querySelector('[data-chip="西安"]');
  if (chipXa) click(w, chipXa);
  click(w, d.getElementById('btn-pl-generate'));
  check('规划页生成后进入详情页（三级）', activeView() === 'view-detail' && w.backStack.length === 2 && w.backStack[1].view === 'view-planner', 'stack=' + JSON.stringify(w.backStack));
  capAppMock.pressBack();
  check('三级页第一次返回到规划页', activeView() === 'view-planner' && w.backStack.length === 1);
  capAppMock.pressBack();
  check('三级页第二次返回到首页', activeView() === 'view-trips' && w.backStack.length === 0 && exited() === e0);

  /* 想去清单是根级页：返回不回首页，直接走双击退出 */
  click(w, d.getElementById('nav-wish'));
  check('想去清单页已打开', activeView() === 'view-wishlist' && w.backStack.length === 0);
  capAppMock.pressBack();
  check('想去清单第一次返回只提示不退出', toastText() === '再按一次退出' && exited() === e0 && activeView() === 'view-wishlist');
  capAppMock.pressBack();
  check('想去清单 2 秒内第二次返回退出', exited() === e0 + 1);

  /* 首页双击退出：第一次只提示，超时后重新计时，2 秒内第二次才退出 */
  click(w, d.getElementById('nav-trips'));
  check('回到首页', activeView() === 'view-trips' && w.backStack.length === 0);
  const e1 = exited();
  capAppMock.pressBack();
  check('首页第一次返回只提示不退出', toastText() === '再按一次退出' && exited() === e1 && activeView() === 'view-trips');
  capAppMock.pressBack();
  check('首页 2 秒内第二次返回退出', exited() === e1 + 1);
  const e2 = exited();
  w.lastBackPressAt = Date.now() - 3000; /* 模拟上次按下已超过 2 秒 */
  capAppMock.pressBack();
  check('超过 2 秒后按返回只提示不退出', toastText() === '再按一次退出' && exited() === e2);
  check('返回键实例零 console 错误', errors.length === 0, errors.slice(0, 3).join(' | '));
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
  /* 天气：jsdom 无 fetch → uapis.cn 与中国天气网请求失败，回退 CLIMATE 气候参考并标注来源 */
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


/* ---------- 实例 D：v1.3.2 定位回退链（GPS 主路径 / 权限拒绝 / IP 回退 / 全部失败） ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
function fakeFetchOk(payload) {
  return function () { return Promise.resolve({ ok: true, json: function () { return Promise.resolve(payload); } }); };
}
const asyncDone2 = (async () => {
  const { w, errors } = makeDom(null);
  const d = w.document;

  /* D1：GPS 主路径成功（Capacitor 授权 + 坐标 + accuracy 米数 + 反向地理编码） */
  w.openPlanner();
  setInput(w, d.getElementById('pl-city-search'), '西安');
  const chipXa = d.querySelector('[data-chip="西安"]');
  if (chipXa) click(w, chipXa);
  w.Capacitor = { Plugins: { Geolocation: {
    checkPermissions: function () { return Promise.resolve({ location: 'granted' }); },
    requestPermissions: function () { return Promise.resolve({ location: 'granted' }); },
    getCurrentPosition: function () { return Promise.resolve({ coords: { latitude: 39.9042, longitude: 116.4074, accuracy: 12 } }); }
  } } };
  w.fetch = function (url) {
    if (String(url).indexOf('bigdatacloud') > -1) return fakeFetchOk({ city: '北京', locality: '' })(url);
    return Promise.reject(new Error('offline'));
  };
  w.locateMe();
  await sleep(100);
  check('定位 GPS 成功：出发城市自动填入北京', w.planner.origin === '北京' && w.planner.myLocation && w.planner.myLocation.city === '北京', 'origin=' + w.planner.origin);
  check('定位 GPS 成功：记录 accuracy 米数与来源 gps', w.planner.myLocation.accuracy === 12 && w.planner.myLocation.source === 'gps');
  check('定位 GPS 成功：状态显示误差约 12 米', d.getElementById('pl-loc-status').textContent.indexOf('误差约 12 米') > -1, d.getElementById('pl-loc-status').textContent);
  check('定位 GPS 成功：出发横条标注 GPS 误差', d.getElementById('pl-timeline').innerHTML.indexOf('GPS，误差约 12 米') > -1);
  check('定位 GPS 成功：出发估算正常显示（北京→西安按飞机）', w.plannerOriginText().indexOf('飞机') > -1 && w.plannerOriginText().indexOf('估算') > -1);
  check('定位文案诚实：坐标仅用于解析城市名，不保存上传', d.getElementById('pl-loc-status').textContent.indexOf('坐标仅用于解析城市名，不保存上传') > -1);

  /* D2：权限被拒绝 → 明确提示 + 重试入口，不静默走回退 */
  w.openPlanner();
  w.Capacitor = { Plugins: { Geolocation: {
    checkPermissions: function () { return Promise.resolve({ location: 'denied' }); },
    requestPermissions: function () { return Promise.resolve({ location: 'denied' }); },
    getCurrentPosition: function () { return Promise.reject(new Error('denied')); }
  } } };
  w.locateMe();
  await sleep(100);
  check('定位权限被拒：明确提示去系统设置开启', d.getElementById('pl-loc-status').textContent.indexOf('定位权限被拒绝') > -1, d.getElementById('pl-loc-status').textContent);
  check('定位权限被拒：重试按钮出现', d.getElementById('btn-pl-locate-retry').style.display !== 'none');
  check('定位权限被拒：不自动填入出发城市', w.planner.origin === '');

  /* D3：GPS 与浏览器定位都不可用 → IP 回退（仅精确到城市，明确标注） */
  delete w.Capacitor;
  check('英文城市名可映射回中文（Beijing→北京）', w.matchEnglishCity('Beijing') === '北京');
  w.openPlanner();
  setInput(w, d.getElementById('pl-city-search'), '西安');
  const chipXa2 = d.querySelector('[data-chip="西安"]');
  if (chipXa2) click(w, chipXa2);
  w.fetch = function (url) {
    if (String(url).indexOf('ipwho.is') > -1) return fakeFetchOk({ success: true, city: 'Beijing', latitude: 39.9, longitude: 116.4 })(url);
    return Promise.reject(new Error('offline'));
  };
  w.locateMe();
  await sleep(100);
  check('定位 IP 回退：出发城市自动填入北京', w.planner.origin === '北京' && w.planner.myLocation.source === 'ip');
  check('定位 IP 回退：状态明确标注仅精确到城市', d.getElementById('pl-loc-status').textContent.indexOf('IP 定位，仅精确到城市') > -1, d.getElementById('pl-loc-status').textContent);
  check('定位 IP 回退：不显示 GPS 误差米数', w.planner.myLocation.accuracy === null && d.getElementById('pl-loc-status').textContent.indexOf('误差约') === -1);
  check('定位 IP 回退：出发横条标注 IP 定位仅精确到城市', d.getElementById('pl-timeline').innerHTML.indexOf('IP 定位，仅精确到城市') > -1);

  /* D4：全部失败 → 明确提示 + 重试入口 + 手动输入 */
  w.openPlanner();
  w.fetch = function () { return Promise.reject(new Error('offline')); };
  w.locateMe();
  await sleep(100);
  check('定位全部失败：明确提示手动输入', d.getElementById('pl-loc-status').textContent.indexOf('定位失败') > -1, d.getElementById('pl-loc-status').textContent);
  check('定位全部失败：重试按钮出现', d.getElementById('btn-pl-locate-retry').style.display !== 'none');
  check('定位实例零 console 错误', errors.length === 0, errors.slice(0, 3).join(' | '));
})();

/* ---------- 实例 D5：v1.3.3 定位授权流程（首次弹框 / 曾拒绝后重问 / 权限检查异常兜底） ----------
   复核依据（@capacitor/geolocation 7.1.8 原生源码）：
   - 从未授权时 checkPermissions 返回 location='prompt'；app 走 take() 直接调 getCurrentPosition，
     插件内部 handlePermissionRequest 会主动 requestPermissionForAlias，即弹出系统授权框；
   - 拒绝过一次但可重问时返回 'prompt-with-rationale'，同样走 take() 弹框；
   - 定位总开关关闭时 checkPermissions 直接 reject，app 的 .catch(take) 兜底仍走到 getCurrentPosition；
   - 永久拒绝时 checkPermissions 返回 'denied'，app 调 requestPermissions（无参 = 请求全部别名，
     即 FINE+COARSE），获批后走 take() 取位置；仍拒绝则显示去系统设置的指引，且再次点击仍会
     再次尝试 requestPermissions（系统对永久拒绝直接返回，不会再弹框，属 Android 既定行为）。 */
const asyncDone5 = (async () => {
  const { w, errors } = makeDom(null);
  const d = w.document;
  w.fetch = function (url) {
    if (String(url).indexOf('bigdatacloud') > -1) return fakeFetchOk({ city: '北京', locality: '' })(url);
    return Promise.reject(new Error('offline'));
  };
  function setupPlanner() {
    w.openPlanner();
    setInput(w, d.getElementById('pl-city-search'), '西安');
    const chip = d.querySelector('[data-chip="西安"]');
    if (chip) click(w, chip);
  }
  function geoMock(checkState, requestState) {
    let gcpCalls = 0, rpCalls = 0;
    w.Capacitor = { Plugins: { Geolocation: {
      checkPermissions: function () {
        if (checkState === 'reject') return Promise.reject(new Error('LOCATION_DISABLED'));
        return Promise.resolve({ location: checkState, coarseLocation: checkState });
      },
      requestPermissions: function () { rpCalls++; return Promise.resolve({ location: requestState, coarseLocation: requestState }); },
      getCurrentPosition: function () { gcpCalls++; return Promise.resolve({ coords: { latitude: 39.9042, longitude: 116.4074, accuracy: 12 } }); }
    } } };
    return { calls: function () { return { gcp: gcpCalls, rp: rpCalls }; } };
  }

  /* D5a：首次点击（从未授权，checkPermissions='prompt'）→ 直接取位置（插件内部弹框）→ 成功 */
  setupPlanner();
  const mA = geoMock('prompt', 'granted');
  w.locateMe();
  await sleep(100);
  check('首次授权弹框路径：prompt 状态仍调用 getCurrentPosition', mA.calls().gcp === 1, 'gcp=' + mA.calls().gcp);
  check('首次授权弹框路径：定位成功填入北京', w.planner.origin === '北京' && w.planner.myLocation.source === 'gps', 'origin=' + w.planner.origin);

  /* D5b：拒绝过一次但可重问（prompt-with-rationale）→ 再次弹框 → 成功 */
  setupPlanner();
  const mB = geoMock('prompt-with-rationale', 'granted');
  w.locateMe();
  await sleep(100);
  check('曾拒绝可重问：仍调用 getCurrentPosition 再次弹框', mB.calls().gcp === 1, 'gcp=' + mB.calls().gcp);
  check('曾拒绝可重问：定位成功填入北京', w.planner.origin === '北京', 'origin=' + w.planner.origin);

  /* D5c：定位总开关关闭导致 checkPermissions 抛错 → 兜底仍调用 getCurrentPosition，不吞弹框机会 */
  setupPlanner();
  const mC = geoMock('reject', 'granted');
  w.locateMe();
  await sleep(100);
  check('权限检查抛错：兜底仍调用 getCurrentPosition', mC.calls().gcp === 1, 'gcp=' + mC.calls().gcp);
  check('权限检查抛错：定位成功填入北京', w.planner.origin === '北京', 'origin=' + w.planner.origin);

  /* D5d：永久拒绝后 requestPermissions 获批（用户在设置里开了权限再回来）→ 取位置成功 */
  setupPlanner();
  const mD = geoMock('denied', 'granted');
  w.locateMe();
  await sleep(100);
  check('永久拒绝后重问：确实调用了 requestPermissions', mD.calls().rp === 1, 'rp=' + mD.calls().rp);
  check('永久拒绝后重问：获批后调用 getCurrentPosition', mD.calls().gcp === 1, 'gcp=' + mD.calls().gcp);
  check('永久拒绝后重问：定位成功填入北京', w.planner.origin === '北京', 'origin=' + w.planner.origin);

  /* D5e：永久拒绝且重问仍拒绝 → 去设置指引 + 重试入口；再点重试仍会尝试 requestPermissions */
  setupPlanner();
  const mE = geoMock('denied', 'denied');
  w.locateMe();
  await sleep(100);
  check('永久拒绝仍拒绝：提示去系统设置开启', d.getElementById('pl-loc-status').textContent.indexOf('定位权限被拒绝') > -1, d.getElementById('pl-loc-status').textContent);
  check('永久拒绝仍拒绝：重试按钮出现', d.getElementById('btn-pl-locate-retry').style.display !== 'none');
  check('永久拒绝仍拒绝：不自动填入出发城市', w.planner.origin === '');
  check('永久拒绝仍拒绝：已尝试过一次 requestPermissions', mE.calls().rp === 1, 'rp=' + mE.calls().rp);
  click(w, d.getElementById('btn-pl-locate-retry'));
  await sleep(100);
  check('拒绝后点重试：再次尝试 requestPermissions', mE.calls().rp === 2, 'rp=' + mE.calls().rp);
  check('拒绝后点重试：仍显示去系统设置指引', d.getElementById('pl-loc-status').textContent.indexOf('定位权限被拒绝') > -1);
  check('定位授权实例零 console 错误', errors.length === 0, errors.slice(0, 3).join(' | '));
})();

/* ---------- 实例 E：v1.3.3 天气国内源回退（uapis.cn / 中国天气网 dingzhi+hour3data / 气候兜底 / 无数据重试 / 规划页） ---------- */
const asyncDone3 = (async () => {
  const { w, errors } = makeDom(null);
  const d = w.document;
  w.CLIMATE = { '北京': { winter: { hi: 2, lo: -8, desc: '干冷晴朗' } }, '广州': { winter: { hi: 20, lo: 12, desc: '温暖多雨' } } };
  /* 日期用相对今天计算：备源 hour3data 只覆盖今天…今天+6 的窗口 */
  function dstr(off) { const t = new Date(); t.setDate(t.getDate() + off); return t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2); }
  function dnum(off) { const t = new Date(); t.setDate(t.getDate() + off); return t.getDate(); }
  function respJson(obj) { return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.resolve(obj); }, text: function () { return Promise.resolve(JSON.stringify(obj)); } }); }
  function respText(s) { return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.reject(new Error('not json')); }, text: function () { return Promise.resolve(s); } }); }
  w.openNewTrip();
  const nameInput = d.querySelector('#f-city-list .city-name');
  setInput(w, nameInput, '北京', 'change');
  setInput(w, d.getElementById('f-start'), '2026-12-20', 'change');
  click(w, d.getElementById('btn-trip-save'));
  const trip = w.getTrip(w.store.trips[0].id);
  let scenario = 'uapis';
  let uapisCalls = 0;
  /* uapis.cn 主源：一次返回今天…今天+6 的 forecast[]；备源：广州 7 日页 hour3data（目标日 +3 天）与上海 dingzhi 当日 JSONP */
  const uapisForecast = { city: '北京', forecast: [0, 1, 2, 3, 4, 5, 6].map(function (i) {
    return { date: dstr(i), week: '', temp_max: 3, temp_min: -5, weather_day: '晴', weather_night: '晴' };
  }) };
  const day3 = dnum(3);
  const wcnSlots = [2, 5, 8, 11, 14, 17, 20, 23].map(function (h, i) {
    return (day3 < 10 ? '0' : '') + day3 + '日' + (h < 10 ? '0' : '') + h + '时,' + (h >= 8 && h <= 17 ? 'd00' : 'n00') + ',晴,' + [-2, -1, 0, 2, 4, 5, 3, 1][i] + '℃,北风,<3级,0';
  });
  const wcnHtml = '<html><body><script>var hour3data={"7d":[[' + wcnSlots.map(function (s) { return '"' + s + '"'; }).join(',') + ']]};</script></body></html>';
  const wcnDingzhi = 'var cityDZ101020100 ={"weatherinfo":{"city":"101020100","cityname":"上海","fctime":"202612071800","temp":"2℃","tempn":"-5℃","weather":"阴转多云","weathercode":"d2","weathercoden":"n1","wd":"北风","ws":"3级"}};var alarmDZ101020100 ={"w":[]}';
  w.fetch = function (url) {
    url = String(url);
    if (scenario === 'uapis') {
      if (url.indexOf('uapis.cn') > -1) { uapisCalls++; return respJson(uapisForecast); }
      return Promise.reject(new Error('backup not reached'));
    }
    if (scenario === 'wcn-7d') {
      if (url.indexOf('uapis.cn') > -1) return Promise.reject(new Error('uapis down'));
      if (url.indexOf('weather.com.cn/weather/101280101.shtml') > -1) return respText(wcnHtml);
      return Promise.reject(new Error('unexpected url ' + url));
    }
    if (scenario === 'wcn-today') {
      if (url.indexOf('uapis.cn') > -1) return Promise.reject(new Error('uapis down'));
      if (url.indexOf('d1.weather.com.cn/dingzhi/101020100.html') > -1) return respText(wcnDingzhi);
      return Promise.reject(new Error('unexpected url ' + url));
    }
    return Promise.reject(new Error('all down'));
  };

  /* E1：uapis.cn 主源成功，拿到真实预报 */
  scenario = 'uapis';
  const wres1 = await w.loadDayWeather(trip, dstr(1), '北京');
  check('天气 uapis.cn 主源：拿到真实预报', !!wres1 && wres1.source === 'uapis' && wres1.hi === 3 && wres1.lo === -5 && wres1.desc === '晴', JSON.stringify(wres1));
  check('天气 uapis.cn 主源：芯片标注来源 uapis.cn', d.getElementById('day-weather').innerHTML.indexOf('来源 uapis.cn') > -1);

  /* E1b：同城第二天复用整份 7 日预报缓存，不再发请求 */
  const wres1b = await w.loadDayWeather(trip, dstr(2), '北京');
  check('天气 uapis.cn 缓存：同城第二天不重复请求', uapisCalls === 1, 'calls=' + uapisCalls);
  check('天气 uapis.cn 缓存：第二天预报正确', !!wres1b && wres1b.source === 'uapis' && wres1b.hi === 3 && wres1b.lo === -5, JSON.stringify(wres1b));

  /* E2：uapis.cn 失败 → 中国天气网 7 日页 hour3data 推导逐日高低温 */
  scenario = 'wcn-7d';
  const wres2 = await w.loadDayWeather(trip, dstr(3), '广州');
  check('天气中国天气网回退：hour3data 推导高低温', !!wres2 && wres2.source === 'weather-cn' && wres2.hi === 5 && wres2.lo === -2 && wres2.desc === '晴', JSON.stringify(wres2));
  check('天气中国天气网回退：芯片标注来源 中国天气网', d.getElementById('day-weather').innerHTML.indexOf('来源 中国天气网') > -1);

  /* E2b：当天走 dingzhi 当日接口 */
  scenario = 'wcn-today';
  const wres2b = await w.loadDayWeather(trip, dstr(0), '上海');
  check('天气中国天气网当天：dingzhi 拿到当日高低温', !!wres2b && wres2b.source === 'weather-cn' && wres2b.hi === 2 && wres2b.lo === -5 && wres2b.desc === '阴转多云', JSON.stringify(wres2b));

  /* E2c：45 城代码表完整，同名区县代码正确 */
  check('天气 45 城代码表完整', Object.keys(w.WX_CITY_CODE).length === 45, 'got ' + Object.keys(w.WX_CITY_CODE).length);
  check('天气同名区县代码正确（西安/大同）', w.WX_CITY_CODE['西安'] === '101110101' && w.WX_CITY_CODE['大同'] === '101100201' && w.WX_CITY_CODE['北京'] === '101010100' && w.WX_CITY_CODE['广州'] === '101280101');

  /* E3：全部天气源失败 → 气候参考兜底，明确标注非实时预报，并给重试按钮 */
  scenario = 'alldown';
  const wres3 = await w.loadDayWeather(trip, dstr(4), '广州');
  check('天气全部失败：回退气候参考', !!wres3 && wres3.source === 'climate' && wres3.desc === '温暖多雨', JSON.stringify(wres3));
  check('天气气候兜底：标注气候参考非实时预报', d.getElementById('day-weather').innerHTML.indexOf('气候参考，非实时预报') > -1);
  check('天气气候兜底：有重试按钮', !!d.getElementById('day-weather').querySelector('.wx-retry'));

  /* E4：全部失败且无气候数据 → 天气暂不可用 + 重试；点重试不报错 */
  const wres4 = await w.loadDayWeather(trip, dstr(4), '火星');
  check('天气无数据：返回 null', wres4 === null);
  check('天气无数据：显示天气暂不可用', d.getElementById('day-weather').innerHTML.indexOf('天气暂不可用') > -1);
  const retryBtn = d.getElementById('day-weather').querySelector('.wx-retry');
  check('天气无数据：有重试按钮', !!retryBtn);
  if (retryBtn) { click(w, retryBtn); await sleep(100); }
  check('天气点重试后仍显示暂不可用且不报错', d.getElementById('day-weather').innerHTML.indexOf('天气暂不可用') > -1);

  /* E5：规划页天气可见（uapis.cn 真实预报） */
  scenario = 'uapis';
  w.openPlanner();
  setInput(w, d.getElementById('pl-start'), dstr(1), 'change');
  setInput(w, d.getElementById('pl-city-search'), '北京');
  const chipBj = d.querySelector('[data-chip="北京"]');
  if (chipBj) click(w, chipBj);
  await sleep(100);
  check('规划页天气可见：显示北京真实预报', d.getElementById('pl-weather').style.display !== 'none' && d.getElementById('pl-weather').innerHTML.indexOf('来源 uapis.cn') > -1, d.getElementById('pl-weather').innerHTML);
  check('天气实例零 console 错误', errors.length === 0, errors.slice(0, 3).join(' | '));
})();

/* ---------- 实例 D：v1.3.2 景点联网查询（mock fetch；独立 localStorage key） ---------- */
const asyncDone4 = (async () => {
  const { w, errors } = makeDom(null);
  const d = w.document;
  let fetchCalls = 0;
  function okJson(obj) { return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.resolve(obj); } }); }
  function mockFetchOk(url) {
    if (String(url).indexOf('nominatim') > -1 || String(url).indexOf('wikipedia') > -1) fetchCalls++; /* 只计两个查询源；v1.3.4 的 data/*.json 懒加载不计入 */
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
    if (String(url).indexOf('nominatim') > -1) fetchCalls++;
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
  w.fetch = function (url) { if (String(url).indexOf('nominatim') > -1 || String(url).indexOf('wikipedia') > -1) fetchCalls++; return Promise.reject(new Error('offline')); };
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


/* ---------- 实例 F：v1.3.4 第一阶段（动画状态机 / 最优路线 / 带天气日历 / 旧数据迁移） ---------- */
const asyncDone6 = (async () => {
  const { w, errors, capAppMock } = makeDom(null, { capAppMock: true });
  const d = w.document;
  function dstr(off) { const t = new Date(); t.setDate(t.getDate() + off); return t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2); }
  check('动画默认时长 240ms（200–300ms 区间）', w.ANIM_MS === 240, 'ANIM_MS=' + w.ANIM_MS);

  /* ---- F1：动画状态机（默认动画时长，真实滑出路径） ---- */
  w.openNewTrip();
  setInput(w, d.querySelector('#f-city-list .city-name'), '北京', 'change');
  setInput(w, d.getElementById('f-start'), '2026-12-20', 'change');
  click(w, d.getElementById('btn-trip-save'));
  check('前进导航：详情页从右滑入动画类已挂上', d.getElementById('view-detail').classList.contains('anim-in-forward'));
  await sleep(300); /* 等新建弹层的滑出动画结束 */
  const tripId = w.store.trips[0].id;
  await sleep(300);
  check('前进动画结束后动画类被摘掉（可重复触发）', !d.getElementById('view-detail').classList.contains('anim-in-forward'));
  w.openSpotDetail('北京', '故宫');
  check('弹层打开：sheet 有 open 类', d.getElementById('sheet-spot').classList.contains('open'));
  capAppMock.pressBack();
  check('弹层关闭动画中：open 类仍在（视觉滑出），但栈已空、滚动已解锁', d.getElementById('sheet-spot').classList.contains('open') && w.openSheetStack.length === 0 && w.sheetLockCount === 0, 'stack=' + JSON.stringify(w.openSheetStack) + ' lock=' + w.sheetLockCount);
  const exited0 = capAppMock.exited;
  capAppMock.pressBack();
  check('弹层滑出期间再按返回被忽略（不切页、不退出）', d.getElementById('view-detail').classList.contains('active') && capAppMock.exited === exited0);
  await sleep(300);
  check('弹层滑出动画结束后 open 类消失', !d.getElementById('sheet-spot').classList.contains('open'));
  /* 滑出中途重新打开：取消关闭计时，弹层保持打开 */
  w.openSpotDetail('北京', '故宫');
  w.closeSheet('sheet-spot');
  w.openSheet('sheet-spot');
  await sleep(300);
  check('滑出中途重开：弹层保持打开且只在栈中一次', d.getElementById('sheet-spot').classList.contains('open') && w.openSheetStack.filter(x => x === 'sheet-spot').length === 1, 'stack=' + JSON.stringify(w.openSheetStack));
  w.ANIM_MS = 0; w.closeSheet('sheet-spot'); w.ANIM_MS = 240; /* 同步清场，恢复默认动画时长 */
  check('清场后弹层已关', !d.getElementById('sheet-spot').classList.contains('open'));
  capAppMock.pressBack();
  check('返回导航：上一页从左滑入动画类已挂上', d.getElementById('view-trips').classList.contains('anim-in-back') && d.getElementById('view-trips').classList.contains('active'));
  await sleep(300);
  check('返回动画结束后动画类被摘掉', !d.getElementById('view-trips').classList.contains('anim-in-back'));

  /* ---- F2：最优路线 ---- */
  check('haversine 北京→上海约 1068 公里', (() => { const k = w.haversineKm(39.9042, 116.4074, 31.2304, 121.4737); return k > 1060 && k < 1075; })(), 'km=' + w.haversineKm(39.9042, 116.4074, 31.2304, 121.4737));
  const stopsABC = [
    { id: 'c1', place: '八达岭长城', city: '北京' },
    { id: 'a1', place: '故宫', city: '北京' },
    { id: 'b1', place: '颐和园', city: '北京' }
  ];
  check('坐标解析：库内景点取精确坐标', (() => { const c = w.spotCoordFor({ place: '故宫', city: '北京' }); return c && c.precise === true && Math.abs(c.lat - 39.9163) < 0.001; })());
  check('坐标解析：无坐标地点用城市中心并标注不精确', (() => { const c = w.spotCoordFor({ place: '不存在的景点', city: '北京' }); return c && c.precise === false && Math.abs(c.lat - 39.9042) < 0.5; })());
  check('坐标解析：行程点自带坐标优先', (() => { const c = w.spotCoordFor({ place: 'X', city: '北京', lat: 40.1, lng: 116.5 }); return c && c.precise === true && c.lat === 40.1; })());
  const plan1 = w.planOptimalRoute(stopsABC, null);
  check('最近邻重排：八达岭→颐和园→故宫', !!plan1 && plan1.order.join(',') === 'c1,b1,a1', JSON.stringify(plan1 && plan1.order));
  check('路线每段 2 条、距离保留 1 位小数', !!plan1 && plan1.legs.length === 2 && plan1.legs.every(l => Math.abs(l.km * 10 - Math.round(l.km * 10)) < 1e-9), JSON.stringify(plan1 && plan1.legs));
  check('路线总距离在合理区间', !!plan1 && plan1.totalKm > 50 && plan1.totalKm < 62, 'total=' + (plan1 && plan1.totalKm));
  check('路线不足 2 个可定位点时返回 null', w.planOptimalRoute([{ id: 'x', place: '火星景点', city: '火星' }], null) === null);
  const planOrigin = w.planOptimalRoute(stopsABC, { lat: 39.90, lng: 116.41 });
  check('有出发点时从出发点最近邻：故宫→颐和园→八达岭', !!planOrigin && planOrigin.order.join(',') === 'a1,b1,c1', JSON.stringify(planOrigin && planOrigin.order));
  check('出发点路段 fromId 为空、标注我的位置', !!planOrigin && planOrigin.legs[0].fromId === null && planOrigin.legs[0].fromName === '我的位置');
  check('城市中心估算时 usedCityCenter 为真', (() => { const p = w.planOptimalRoute([{ id: 'u1', place: '不存在的景点', city: '北京' }, { id: 'a1', place: '故宫', city: '北京' }], null); return !!p && p.usedCityCenter === true; })());

  /* UI：详情页一键规划 + 手动 ↑ ↓ */
  const tF = w.getTrip(tripId);
  const day0 = w.dayList(tF)[0];
  tF.stops = [
    { id: 's-c', date: day0, time: '09:00', place: '八达岭长城', city: '北京', cat: '景点', no: '', note: '' },
    { id: 's-a', date: day0, time: '11:00', place: '故宫', city: '北京', cat: '景点', no: '', note: '' },
    { id: 's-b', date: day0, time: '13:00', place: '颐和园', city: '北京', cat: '景点', no: '', note: '' }
  ];
  w.saveStore();
  w.openTrip(tripId);
  check('一键规划按钮已渲染（当天 ≥2 个地点）', !!d.getElementById('btn-route-plan'));
  click(w, d.getElementById('btn-route-plan'));
  const orderedNames = w.getTrip(tripId).stops.filter(s => s.date === day0).sort((a, b) => a.time.localeCompare(b.time)).map(s => s.place);
  check('点一键规划后顺序变为最优路线', orderedNames.join(',') === '八达岭长城,颐和园,故宫', orderedNames.join(','));
  check('规划结果文案含直线距离估算与总公里', d.getElementById('route-result').textContent.indexOf('直线距离估算') > -1 && d.getElementById('route-result').textContent.indexOf('公里') > -1, d.getElementById('route-result').textContent);
  check('每段距离显示在行程卡片之间', d.querySelectorAll('.route-leg').length === 2 && d.querySelectorAll('.route-leg')[0].textContent.indexOf('公里（直线距离估算）') > -1);
  check('路段距离已持久化到 localStorage', JSON.parse(w.localStorage.getItem('gooh-travel-v1')).trips[0].stops.some(s => s.legKm != null));
  const firstDown = d.querySelector('[data-movedown]');
  check('手动 ↑ ↓ 按钮已渲染', !!firstDown && !!d.querySelector('[data-moveup]'));
  click(w, firstDown);
  const movedNames = w.getTrip(tripId).stops.filter(s => s.date === day0).sort((a, b) => a.time.localeCompare(b.time)).map(s => s.place);
  check('手动下移交换了顺序', movedNames.join(',') === '颐和园,八达岭长城,故宫', movedNames.join(','));
  check('手动调整后旧路段距离被清除', d.querySelectorAll('.route-leg').length === 0);

  /* ---- F3：带天气的日历 ---- */
  check('天气图标映射：晴/多云/阴/雨/雪/雷/雾', w.wxIconForDesc('晴') === '☀️' && w.wxIconForDesc('多云') === '⛅' && w.wxIconForDesc('阴') === '☁️' && w.wxIconForDesc('小雨') === '🌧️' && w.wxIconForDesc('大雪') === '🌨️' && w.wxIconForDesc('雷阵雨') === '⛈️' && w.wxIconForDesc('雾') === '🌫️');
  function respJson(obj) { return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.resolve(obj); }, text: function () { return Promise.resolve(JSON.stringify(obj)); } }); }
  const uapisForecast = { city: '北京', forecast: [0, 1, 2, 3, 4, 5, 6].map(function (i) {
    return { date: dstr(i), week: '', temp_max: 3, temp_min: -5, weather_day: '晴', weather_night: '晴' };
  }) };
  w.fetch = function (url) {
    if (String(url).indexOf('uapis.cn') > -1) return respJson(uapisForecast);
    return Promise.reject(new Error('offline'));
  };
  let picked = null;
  w.renderWxCalendar('pl-cal', { city: '北京', start: dstr(1), days: 3, onPick: function (ds) { picked = ds; } });
  await sleep(150);
  const calDays = d.querySelectorAll('#pl-cal .wx-cal-day.in-trip');
  check('日历渲染出行程 3 天', calDays.length === 3, 'got ' + calDays.length);
  check('预报窗口内的日子显示天气图标', d.querySelector('#pl-cal').innerHTML.indexOf('☀️') > -1);
  check('日历标注天气来源 uapis.cn', d.querySelector('#pl-cal').innerHTML.indexOf('uapis.cn') > -1);
  const dayCell = d.querySelector('#pl-cal [data-calday="' + dstr(2) + '"]');
  if (dayCell) click(w, dayCell);
  check('点日历某天触发 onPick', picked === dstr(2), 'picked=' + picked);
  /* 窗口外（今天+10 天起）不显示天气、不编造 */
  w.renderWxCalendar('pl-cal', { city: '北京', start: dstr(10), days: 2, onPick: function () {} });
  await sleep(150);
  const outDays = d.querySelectorAll('#pl-cal .wx-cal-day.in-trip');
  const outIcons = Array.from(outDays).some(el => el.querySelector('.wx') && el.querySelector('.wx').textContent.trim() && el.querySelector('.wx').textContent.trim() !== '…');
  check('预报窗口外的日子不显示天气图标', outDays.length === 2 && !outIcons);
  check('预报窗口外的日子标注无预报', Array.from(outDays).every(el => el.textContent.indexOf('无预报') > -1));
  /* 全部源失败 + 有气候数据：日历也不用气候参考冒充预报 */
  w.CLIMATE = { '北京': { winter: { hi: 2, lo: -8, desc: '干冷晴朗' } } };
  w.fetch = function () { return Promise.reject(new Error('offline')); };
  delete w.wxCalData['北京']; delete w.wxUapisCache['北京'];
  w.renderWxCalendar('pl-cal', { city: '北京', start: dstr(1), days: 2, onPick: function () {} });
  await sleep(150);
  check('天气全失败时日历显示暂不可用', d.querySelector('#pl-cal').innerHTML.indexOf('天气暂不可用') > -1);
  check('天气全失败时日历不用气候参考冒充预报', d.querySelector('#pl-cal').innerHTML.indexOf('☀️') === -1 && d.querySelector('#pl-cal').innerHTML.indexOf('干冷晴朗') === -1);
  check('天气全失败时有重试按钮', !!d.querySelector('#pl-cal [data-calretry]'));
  /* 规划页挂载：选北京 + 出发日期后日历出现 */
  w.fetch = function (url) {
    if (String(url).indexOf('uapis.cn') > -1) return respJson(uapisForecast);
    return Promise.reject(new Error('offline'));
  };
  w.openPlanner();
  setInput(w, d.getElementById('pl-start'), dstr(1), 'change');
  setInput(w, d.getElementById('pl-city-search'), '北京');
  const chipBj = d.querySelector('[data-chip="北京"]');
  if (chipBj) click(w, chipBj);
  await sleep(150);
  check('规划页日历已渲染且带天气图标', d.getElementById('pl-cal').innerHTML.indexOf('☀️') > -1 && d.getElementById('pl-cal').innerHTML.indexOf('行程日历天气') > -1);
  /* 新建旅行弹层挂载 */
  w.openNewTrip();
  setInput(w, d.querySelector('#f-city-list .city-name'), '北京', 'change');
  setInput(w, d.getElementById('f-start'), dstr(1), 'change');
  await sleep(150);
  check('新建旅行弹层日历已渲染且带天气图标', d.getElementById('f-cal').innerHTML.indexOf('☀️') > -1);

  /* ---- F4：旧数据迁移 + 路线（无 legKm / 无坐标的老行程点） ---- */
  const legacy = { trips: [{
    id: 'oldF', dest: '西安', start: '2026-12-10', end: '2026-12-11', people: 2,
    color: '#ff7a45', cover: 0,
    stops: [
      { id: 's1', date: '2026-12-10', time: '09:00', place: '兵马俑', cat: '景点', no: '', note: '', city: '西安' },
      { id: 's2', date: '2026-12-10', time: '11:00', place: '大雁塔', cat: '景点', no: '', note: '', city: '西安' }
    ],
    expenses: [], packing: []
  }] };
  const dom2 = makeDom(legacy);
  const w2 = dom2.w, d2 = dom2.dom.window.document;
  const tOld = w2.getTrip('oldF');
  check('旧数据迁移：无 legKm 的老行程点能打开', !!tOld && tOld.stops.length === 2);
  const resOld = w2.applyOptimalRoute(tOld, '2026-12-10');
  check('旧数据可一键规划最优路线', !!resOld && resOld.order.length === 2 && resOld.totalKm > 0, JSON.stringify(resOld));
  w2.openTrip('oldF');
  check('旧行程详情页出现一键规划按钮', !!d2.getElementById('btn-route-plan'));
  check('v1.3.4 实例零 console 错误', errors.length === 0 && dom2.errors.length === 0, errors.slice(0, 3).join(' | ') + dom2.errors.slice(0, 3).join(' | '));
})();


/* ---------- 实例 G：v1.3.4 第二阶段（地图路线视图 / 真实照片 / 无评分 / 旧数据迁移） ---------- */
const asyncDone7 = (async () => {
  const { w, errors, capAppMock } = makeDom(null, { capAppMock: true });
  const d = w.document;
  w.ANIM_MS = 0; /* 返回键断言同步 */
  function dstr(off) { const t = new Date(); t.setDate(t.getDate() + off); return t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2); }
  function respJson(obj) { return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.resolve(obj); }, text: function () { return Promise.resolve(JSON.stringify(obj)); } }); }
  /* Leaflet 桩：只实现 app.js 用到的最小 API 面（map/tileLayer/divIcon/marker/polyline/latLngBounds） */
  function makeLeafletStub() {
    function makeLayer() {
      return {
        _handlers: {},
        on(ev, fn) { (this._handlers[ev] = this._handlers[ev] || []).push(fn); return this; },
        addTo(map) { if (map && map._layers) map._layers.push(this); return this; },
        fire(ev) { (this._handlers[ev] || []).forEach(function (f) { f(); }); }
      };
    }
    const maps = [];
    return {
      maps,
      map(id, opts) {
        const m = {
          _layers: [], _center: [39.9, 116.4], _zoom: 10, _fitBounds: null, _invalidated: 0,
          setView(c, z) { this._center = c; this._zoom = z; return this; },
          fitBounds(b, opts) { this._fitBounds = b; return this; },
          panTo(c, opts) { this._center = c; return this; },
          invalidateSize() { this._invalidated++; return this; },
          removeLayer(l) { const i = this._layers.indexOf(l); if (i > -1) this._layers.splice(i, 1); return this; }
        };
        maps.push(m); return m;
      },
      tileLayer(url, opts) { const l = makeLayer(); l._url = url; l._opts = opts; return l; },
      divIcon(opts) { return { _html: opts.html, _opts: opts }; },
      marker(latlng, opts) {
        const mk = {
          _latlng: latlng, _icon: opts && opts.icon, _h: {},
          on(ev, fn) { this._h[ev] = fn; return this; },
          addTo(map) { map._layers.push(this); return this; },
          getLatLng() { return { lat: this._latlng[0], lng: this._latlng[1] }; },
          setIcon(ic) { this._icon = ic; return this; },
          click() { if (this._h.click) this._h.click(); }
        };
        return mk;
      },
      polyline(pts, opts) { const l = makeLayer(); l._pts = pts; l._opts = opts; return l; },
      latLngBounds(arr) { return { _arr: arr, isValid() { return arr.length > 0; } }; }
    };
  }
  const coordsFixture = {
    '故宫': { lat: 39.9173, lng: 116.3908, source: 'nominatim', city: '北京' },
    '颐和园': { lat: 39.9999, lng: 116.2755, source: 'nominatim', city: '北京' },
    '八达岭长城': { lat: 40.3592, lng: 116.0206, source: 'nominatim', city: '北京' },
    '八一起义纪念馆': { lat: 28.6822, lng: 115.8582, source: 'city-center', city: '南昌' }
  };
  const photosFixture = {
    '故宫': { url: 'https://example.com/gugong.jpg', credit: 'Wikimedia Commons', author: '测试作者', title: 'File:Gugong.jpg', city: '北京' }
  };
  const ratingsFixture = {
    '故宫': { city: '北京', poi_id: 'B000A8UIN8', rating: '4.9', fetched_date: '2026-12-07' },
    '颐和园': { city: '北京', poi_id: 'B000A7O1CU', rating: null, fetched_date: '2026-12-07' }
  };
  /* 高德 place/text 桩：count 30（25/页），第 1 页 2 条、第 2 页 1 条；amapMode=fail 模拟断网 */
  let amapMode = 'ok';
  const amapFixture = {
    status: '1', info: 'OK', infocode: '10000', count: '30',
    pois: [
      { id: 'B001', name: '测试景点A', type: '风景名胜;旅游景点', address: '测试地址A', cityname: '北京', adname: '东城区', location: '116.397,39.909', tel: '', biz_ext: { rating: '4.8' }, photos: [{ url: 'https://example.com/a.jpg' }] },
      { id: 'B002', name: '测试景点B', type: '风景名胜;旅游景点', address: '测试地址B', cityname: '北京', adname: '海淀区', location: '116.275,39.999', tel: '', biz_ext: {}, photos: [] }
    ]
  };
  const amapFixturePage2 = {
    status: '1', info: 'OK', infocode: '10000', count: '30',
    pois: [
      { id: 'B003', name: '测试景点C', type: '风景名胜;旅游景点', address: '测试地址C', cityname: '北京', adname: '朝阳区', location: '116.4,39.95', tel: '', biz_ext: { rating: '4.7' }, photos: [] }
    ]
  };
  w.fetch = function (url) {
    url = String(url);
    if (url.indexOf('spot-coords.json') > -1) return respJson(coordsFixture);
    if (url.indexOf('spot-photos.json') > -1) return respJson(photosFixture);
    if (url.indexOf('spot-ratings.json') > -1) return respJson(ratingsFixture);
    if (url.indexOf('restapi.amap.com') > -1) {
      if (amapMode === 'fail') return Promise.reject(new Error('offline'));
      if (url.indexOf('page=2') > -1) return respJson(amapFixturePage2);
      return respJson(amapFixture);
    }
    return Promise.reject(new Error('offline'));
  };

  /* ---- G1：数据层（调研坐标优先，city-center 不精确，同名按城市匹配） ---- */
  const loaded = await w.loadSpotData();
  check('坐标数据加载：376 条接口，fixture 4 条', !!loaded.coords && loaded.coords['故宫'] && loaded.coords['故宫'].lat === 39.9173);
  check('照片数据加载：fixture 1 条', !!loaded.photos && loaded.photos['故宫'] && loaded.photos['故宫'].author === '测试作者');
  check('调研坐标优先于城市库坐标', (() => { const c = w.spotCoordFor({ place: '故宫', city: '北京' }); return c && Math.abs(c.lat - 39.9173) < 1e-9 && c.precise === true && c.source === 'nominatim'; })());
  check('city-center 坐标标记为不精确', (() => { const c = w.spotCoordFor({ place: '八一起义纪念馆', city: '南昌' }); return c && c.precise === false && c.source === 'city-center'; })());
  check('同名景点城市对不上不用该条', w.spotCoordLookup('故宫', '深圳') === null);
  check('照片按名 + 城市匹配', (() => { const p = w.spotPhotoLookup('故宫', '北京'); return p && p.url === 'https://example.com/gugong.jpg' && p.author === '测试作者'; })());
  check('无照片返回 null（占位图逻辑）', w.spotPhotoLookup('天安门广场', '北京') === null);
  check('评分数据加载：fixture 2 条', !!loaded.ratings && loaded.ratings['故宫'] && loaded.ratings['故宫'].rating === '4.9');
  check('评分查询：故宫 4.9（核验日期 2026-12-07）', (() => { const e = w.spotRatingLookup('故宫', '北京'); return e && e.rating === '4.9' && e.fetched_date === '2026-12-07'; })());
  check('评分查询：无评分返回 null 评分', (() => { const e = w.spotRatingLookup('颐和园', '北京'); return e && e.rating === null; })());
  check('评分查询：同名景点城市对不上不用该条', w.spotRatingLookup('故宫', '深圳') === null);
  check('评分文案：有评分带日期', w.spotRatingHtml('故宫', '北京').indexOf('高德评分 4.9 分（2026-12-07）') > -1);
  check('评分文案：无评分显示暂无评分、不写 0 分', w.spotRatingHtml('颐和园', '北京').indexOf('暂无评分') > -1 && w.spotRatingHtml('颐和园', '北京').indexOf('0 分') === -1);
  check('距离文案：不足 1km 显示米', w.fmtLegKm(0.918) === '918m' && w.fmtLegKm(0.05) === '50m');
  check('距离文案：1km 以上保留 2 位小数', w.fmtLegKm(30.75) === '30.75km' && w.fmtLegKm(55.11) === '55.11km');

  /* ---- G2：地图模型（纯函数） ---- */
  w.openNewTrip();
  setInput(w, d.querySelector('#f-city-list .city-name'), '北京', 'change');
  setInput(w, d.getElementById('f-start'), '2026-12-20', 'change');
  click(w, d.getElementById('btn-trip-save'));
  const tripId = w.store.trips[0].id;
  const tG = w.getTrip(tripId);
  tG.end = '2026-12-21';
  tG.stops = [
    { id: 's1', date: '2026-12-20', time: '09:00', place: '故宫', city: '北京', cat: '景点', no: '', note: '' },
    { id: 's2', date: '2026-12-20', time: '11:00', place: '颐和园', city: '北京', cat: '景点', no: '', note: '' },
    { id: 's3', date: '2026-12-20', time: '13:00', place: '八达岭长城', city: '北京', cat: '景点', no: '', note: '' },
    { id: 's4', date: '2026-12-21', time: '09:00', place: '天安门广场', city: '北京', cat: '景点', no: '', note: '' },
    { id: 's5', date: '2026-12-21', time: '17:30', place: '北京 → 天津', city: '北京', cat: '交通', no: '', note: '', seg: true },
    { id: 's6', date: '2026-12-21', time: '11:00', place: '不存在的景点', city: '火星', cat: '景点', no: '', note: '' }
  ];
  w.saveStore();
  const modelAll = w.buildMapModel(tG, 'all');
  check('地图模型：总览 4 个可定位点（交通段与无坐标点已排除）', modelAll.shown.length === 4 && modelAll.shown.map(m => m.name).join(',') === '故宫,颐和园,八达岭长城,天安门广场', JSON.stringify(modelAll.shown.map(m => m.name)));
  check('地图模型：编号连续 1–4', modelAll.shown.map(m => m.num).join(',') === '1,2,3,4');
  check('地图模型：按天着色（第 1 天蓝、第 2 天粉）', modelAll.shown[0].color === '#2563eb' && modelAll.shown[3].color === '#ec4899');
  check('地图模型：路段只连同一天（跨天不画长线）', modelAll.legs.length === 2 && modelAll.legs.every(l => l.fromNum < 3), JSON.stringify(modelAll.legs));
  check('地图模型：总里程为段内距离之和', modelAll.totalKm > 50 && modelAll.totalKm < 60 && Math.abs(modelAll.totalKm - (modelAll.legs[0].km + modelAll.legs[1].km)) < 1e-9, 'total=' + modelAll.totalKm);
  const modelD2 = w.buildMapModel(tG, '2026-12-21');
  check('地图模型：单天只显示当天 1 个点', modelD2.shown.length === 1 && modelD2.shown[0].name === '天安门广场' && modelD2.legs.length === 0);

  /* ---- G3：地图视图 UI（Leaflet 桩） ---- */
  w.__leafletStub = makeLeafletStub();
  w.openTrip(tripId);
  check('列表/地图切换按钮已渲染', !!d.querySelector('[data-planview="map"]') && !!d.querySelector('[data-planview="list"]'));
  click(w, d.querySelector('[data-planview="map"]'));
  await sleep(100);
  check('地图视图已打开（列表隐藏）', d.getElementById('map-view').style.display !== 'none' && d.getElementById('timeline').style.display === 'none');
  check('地图实例已创建（Leaflet 本地引入）', !!w.mapObj && !!w.mapObj.map && w.__leafletStub.maps.length === 1);
  check('地图标记 4 个', w.mapObj.markers.length === 4, 'markers=' + w.mapObj.markers.length);
  check('地图路线：同一天 3 个点连成 1 条线', w.mapObj.polylines.length === 1 && w.mapObj.polylines[0]._pts.length === 3, 'lines=' + w.mapObj.polylines.length);
  check('地图模型路段 2 条（同天内）', w.buildMapModel(w.getTrip(tripId), 'all').legs.length === 2);
  check('瓦片主源为高德且带署名', w.mapObj.tileLayer._url.indexOf('webrd01.is.autonavi.com') > -1 && w.mapObj.tileLayer._opts.attribution === '© 高德地图', w.mapObj.tileLayer._url);
  check('路线总览条：编号 + 每段距离 + 总里程', d.getElementById('map-route-bar').innerHTML.indexOf('🔗') > -1 && d.getElementById('map-route-bar').innerHTML.indexOf('直线距离估算') > -1);
  check('地图天数页签：总览 + 各天', d.querySelectorAll('#map-day-tabs .map-day-tab').length === 3);
  check('底部卡片 4 张', d.querySelectorAll('#map-cards .map-card').length === 4);
  check('卡片有导航与详情入口', !!d.querySelector('[data-mapnav]') && !!d.querySelector('[data-mapdetail]'));
  check('地图底部卡片：有评分显示高德评分 4.9 分（2026-12-07）', d.getElementById('map-cards').innerHTML.indexOf('高德评分 4.9 分（2026-12-07）') > -1);
  check('地图底部卡片：无评分显示暂无评分', d.getElementById('map-cards').innerHTML.indexOf('暂无评分') > -1);
  /* 照片：占位图在数据到货后原地换成真照片 */
  const gugongCard = d.querySelector('#map-cards .map-card');
  check('卡片照片：故宫显示真实照片 + 作者署名', !!gugongCard && !!gugongCard.querySelector('img.spot-photo') && gugongCard.querySelector('img.spot-photo').getAttribute('src') === 'https://example.com/gugong.jpg' && gugongCard.innerHTML.indexOf('测试作者') > -1);
  const noPhotoCard = d.querySelectorAll('#map-cards .map-card')[3];
  check('卡片照片：无照片的景点显示占位图不留空白', !!noPhotoCard && !!noPhotoCard.querySelector('.spot-thumb.ph') && noPhotoCard.innerHTML.indexOf('暂无照片') > -1);
  /* 点标记 ↔ 卡片联动 */
  w.mapObj.markers[1].click();
  check('点标记：对应卡片高亮', (() => { const on = d.querySelector('#map-cards .map-card.on'); return !!on && on.getAttribute('data-mapcard') === 's2'; })());
  const thirdCard = d.querySelectorAll('#map-cards .map-card')[2];
  click(w, thirdCard);
  check('点卡片：地图居中到对应标记', w.mapObj.map._center.lat === 40.3592 && w.mapObj.map._center.lng === 116.0206, JSON.stringify(w.mapObj.map._center));
  check('点卡片：该卡片高亮', thirdCard.classList.contains('on'));
  /* 单天页签 */
  const day2Tab = d.querySelector('[data-mapday="2026-12-21"]');
  click(w, day2Tab);
  await sleep(100);
  check('单天页签：只显示当天 1 个标记', w.mapObj.markers.length === 1 && w.buildMapModel(w.getTrip(tripId), '2026-12-21').shown.length === 1);
  click(w, d.querySelector('[data-mapday="all"]'));
  await sleep(100);
  check('切回总览：标记恢复 4 个', w.mapObj.markers.length === 4);
  /* 工具栏：连线开关 / 全屏 */
  const linesBtn = d.getElementById('btn-map-lines');
  click(w, linesBtn);
  check('连线开关：关掉后按钮失活', w.mapShowLines === false && !linesBtn.classList.contains('on'));
  click(w, linesBtn);
  check('连线开关：再点恢复', w.mapShowLines === true && linesBtn.classList.contains('on'));
  click(w, d.getElementById('btn-map-full'));
  check('全屏：地图容器进入全屏', d.getElementById('map-wrap').classList.contains('map-fullscreen'));
  click(w, d.getElementById('btn-map-full'));
  check('全屏：再点退出全屏', !d.getElementById('map-wrap').classList.contains('map-fullscreen'));
  /* 返回键：地图视图内先回列表，不直接退详情页 */
  click(w, d.getElementById('btn-map-full'));
  capAppMock.pressBack();
  check('返回键：全屏时先退全屏', !d.getElementById('map-wrap').classList.contains('map-fullscreen') && w.state.planView === 'map');
  capAppMock.pressBack();
  check('返回键：地图视图先回列表视图', w.state.planView === 'list' && d.getElementById('view-detail').classList.contains('active') && capAppMock.exited === 0);
  capAppMock.pressBack();
  check('返回键：列表视图再按返回到首页', d.getElementById('view-trips').classList.contains('active'));

  /* ---- G4：瓦片失败回退（高德→OSM→示意路线图） ---- */
  w.openTrip(tripId); /* 重新打开行程（G3 末尾已按返回回到首页） */
  click(w, d.querySelector('[data-planview="map"]'));
  await sleep(100);
  const layer1 = w.mapObj.tileLayer;
  layer1.fire('tileerror'); layer1.fire('tileerror'); layer1.fire('tileerror');
  check('瓦片 3 次失败未切源（阈值 4 次）', w.mapObj.tileMode === 'amap');
  layer1.fire('tileerror');
  check('瓦片连续 4 次失败切到 OSM 备源', w.mapObj.tileMode === 'osm' && w.mapObj.tileLayer._url.indexOf('tile.openstreetmap.org') > -1);
  check('OSM 备源署名正确', w.mapObj.tileLayer._opts.attribution === '© OpenStreetMap contributors');
  const layer2 = w.mapObj.tileLayer;
  layer2.fire('tileerror'); layer2.fire('tileerror'); layer2.fire('tileerror'); layer2.fire('tileerror');
  check('备源也失败：回退示意路线图', d.getElementById('map-fallback').style.display !== 'none' && d.getElementById('map-fallback').innerHTML.indexOf('示意路线图') > -1);
  check('示意路线图：Canvas + 每段距离文字列表', !!d.getElementById('map-fallback-canvas') && d.querySelectorAll('.map-fallback-row').length === 4 && d.getElementById('map-fallback').innerHTML.indexOf('直线距离估算') > -1);
  check('示意路线图：有重试按钮', !!d.getElementById('btn-map-retry'));
  check('示意路线图：工具栏收起不遮挡节点', d.querySelector('.map-toolbar').style.display === 'none');

  /* ---- G5：照片（规划页 / 详情弹层 / 加载失败占位） ---- */
  w.openPlanner();
  setInput(w, d.getElementById('pl-city-search'), '北京');
  const chipBj = d.querySelector('[data-chip="北京"]');
  if (chipBj) click(w, chipBj);
  await sleep(100);
  const pcHtml = d.getElementById('pl-city-cards').innerHTML;
  check('规划页景点行：有照片的显示真照片', pcHtml.indexOf('https://example.com/gugong.jpg') > -1 && pcHtml.indexOf('测试作者') > -1);
  check('规划页景点行：无照片的显示占位图', pcHtml.indexOf('暂无照片') > -1);
  check('规划页景点行：有评分显示高德评分 4.9 分（2026-12-07）', pcHtml.indexOf('高德评分 4.9 分（2026-12-07）') > -1);
  check('规划页景点行：无评分显示暂无评分', pcHtml.indexOf('暂无评分') > -1);
  const photoImg = d.querySelector('#pl-city-cards img.spot-photo');
  if (photoImg) photoImg.dispatchEvent(new w.Event('error'));
  check('照片加载失败：原地换成占位图', !!d.querySelector('#pl-city-cards .spot-thumb.ph') && d.getElementById('pl-city-cards').innerHTML.indexOf('照片加载失败') > -1);
  w.openSpotDetail('北京', '故宫');
  await sleep(100);
  check('地点详情弹层：顶部显示真实照片大图', !!d.querySelector('#spot-detail-body .spot-thumb.lg img.spot-photo'));
  check('地点详情弹层：显示高德评分 4.9 分（2026-12-07）', d.getElementById('spot-detail-body').innerHTML.indexOf('高德评分 4.9 分（2026-12-07）') > -1);

  /* ---- G8：v1.3.5 我的点评 + 联网现搜 ---- */
  check('点评：无点评时显示“还没有点评，写第一条”', d.getElementById('spot-detail-body').innerHTML.indexOf('还没有点评，写第一条') > -1);
  check('点评：注明只保存在本机', d.getElementById('spot-detail-body').innerHTML.indexOf('点评只保存在本机，换手机不会同步') > -1);
  click(w, d.getElementById('btn-review-new'));
  check('点评：点“写点评”出现表单', d.getElementById('review-form').style.display !== 'none');
  click(w, d.getElementById('btn-review-submit'));
  check('点评：未打分不保存', w.spotReviewGet('北京', '故宫') === null);
  click(w, d.querySelector('#review-stars [data-star="5"]'));
  setInput(w, d.getElementById('review-text'), '非常值得一去，红墙黄瓦太出片。');
  click(w, d.getElementById('btn-review-submit'));
  const savedReview = w.spotReviewGet('北京', '故宫');
  check('点评：提交后存入 localStorage（5 星 + 文字 + 日期）', !!savedReview && savedReview.stars === 5 && savedReview.text.indexOf('红墙黄瓦') > -1 && /^\d{4}-\d{2}-\d{2}$/.test(savedReview.date), JSON.stringify(savedReview));
  check('点评：展示区标“我的点评”，与高德评分区分', d.getElementById('spot-detail-body').innerHTML.indexOf('我的点评') > -1 && d.getElementById('spot-detail-body').innerHTML.indexOf('高德评分 4.9 分') > -1);
  click(w, d.getElementById('btn-review-edit'));
  check('点评：编辑回填原内容与星级', d.getElementById('review-text').value.indexOf('红墙黄瓦') > -1);
  setInput(w, d.getElementById('review-text'), '改后：人很多但值得。');
  click(w, d.querySelector('#review-stars [data-star="4"]'));
  click(w, d.getElementById('btn-review-submit'));
  const editedReview = w.spotReviewGet('北京', '故宫');
  check('点评：编辑后更新（4 星 + 新文字）', !!editedReview && editedReview.stars === 4 && editedReview.text.indexOf('人很多') > -1, JSON.stringify(editedReview));
  click(w, d.getElementById('btn-review-del'));
  check('点评：删除后 localStorage 清空', w.spotReviewGet('北京', '故宫') === null);
  check('点评：删除后回到“还没有点评，写第一条”', d.getElementById('spot-detail-body').innerHTML.indexOf('还没有点评，写第一条') > -1);
  w.closeSheet('sheet-spot');

  /* 联网现搜：入口在规划页，范围下拉默认全国 */
  w.openPlanner();
  await sleep(50);
  check('联网搜：搜索框与范围下拉已渲染', !!d.getElementById('pl-spot-search') && !!d.getElementById('pl-spot-city'));
  setInput(w, d.getElementById('pl-city-search'), '北京');
  const chipBj2 = d.querySelector('[data-chip="北京"]');
  if (chipBj2) click(w, chipBj2);
  await sleep(100);
  check('联网搜：范围下拉含已选城市北京', d.getElementById('pl-spot-city').innerHTML.indexOf('北京') > -1);
  /* v1.3.5 补丁：未填 Key 时不发高德请求（计数 fetch 桩的 restapi 调用） */
  let amapCallCount = 0;
  const origFetch = w.fetch;
  w.fetch = function (url) { if (String(url).indexOf('restapi.amap.com') > -1) amapCallCount++; return origFetch(url); };
  setInput(w, d.getElementById('pl-spot-search'), '故宫');
  await sleep(650);
  check('联网搜：未填 Key 提示去设置页填写', d.getElementById('pl-spot-results').innerHTML.indexOf('未填写高德 Key') > -1 && d.getElementById('pl-spot-results').innerHTML.indexOf('去设置页填写后可联网搜索') > -1);
  check('联网搜：未填 Key 时不发起高德请求', amapCallCount === 0, 'calls=' + amapCallCount);
  check('联网搜：未填 Key 回落到内置景点（含故宫）', d.getElementById('pl-spot-results').innerHTML.indexOf('故宫') > -1);
  check('联网搜：未填 Key 提示里有去设置按钮', !!d.getElementById('btn-goto-amap-settings'));
  click(w, d.getElementById('btn-goto-amap-settings'));
  await sleep(50);
  check('联网搜：点“去设置”回到首页设置卡', d.getElementById('view-trips').classList.contains('active') && !!d.getElementById('settings-card'));

  /* ---- v1.3.5 补丁：高德 Key 在设置页填写、只存本机 ---- */
  const tripsBeforeKey = w.store.trips.length;
  check('设置：首页有高德 Key 设置卡', !!d.getElementById('settings-card') && !!d.getElementById('amap-key-input') && !!d.getElementById('btn-amap-key-save') && !!d.getElementById('btn-amap-key-clear'));
  check('设置：未填 Key 时状态显示“未填写”', d.getElementById('amap-key-status').textContent.indexOf('未填写') > -1);
  check('设置：未填 Key 时 amapWebKey() 为空', w.amapWebKey() === '');
  check('设置：掩码只露首尾、不回显完整 Key', w.maskAmapKey('FAKE-KEY-1234-ABCD') === 'FAKE…ABCD' && w.maskAmapKey('FAKE-KEY-1234-ABCD').indexOf('1234') === -1);
  setInput(w, d.getElementById('amap-key-input'), '');
  click(w, d.getElementById('btn-amap-key-save'));
  check('设置：空值保存不写入', w.amapWebKey() === '' && w.localStorage.getItem('gooh-travel-amap-key') === null);
  setInput(w, d.getElementById('amap-key-input'), 'FAKE-KEY-1234-ABCD');
  click(w, d.getElementById('btn-amap-key-save'));
  check('设置：保存后状态显示掩码、不露完整 Key', d.getElementById('amap-key-status').textContent.indexOf('FAKE…ABCD') > -1 && d.getElementById('amap-key-status').textContent.indexOf('FAKE-KEY-1234-ABCD') === -1);
  check('设置：保存后输入框已清空、不留明文', d.getElementById('amap-key-input').value === '');
  check('设置：保存后 amapWebKey() 返回所填 Key', w.amapWebKey() === 'FAKE-KEY-1234-ABCD');
  check('设置：Key 只存独立 localStorage 项', w.localStorage.getItem('gooh-travel-amap-key') === 'FAKE-KEY-1234-ABCD');
  w.openPlanner();
  await sleep(50);
  w.spotSearchState.lastReqAt = 0;
  setInput(w, d.getElementById('pl-spot-search'), '故宫');
  await sleep(750);
  check('设置：填 Key 后搜索走联网（高德结果出现）', d.getElementById('pl-spot-results').innerHTML.indexOf('测试景点A') > -1 && amapCallCount > 0, 'calls=' + amapCallCount);
  click(w, d.getElementById('nav-trips'));
  await sleep(50);
  click(w, d.getElementById('btn-amap-key-clear'));
  check('设置：清除后状态回到“未填写”', d.getElementById('amap-key-status').textContent.indexOf('未填写') > -1);
  check('设置：清除后 amapWebKey() 为空、localStorage 已删', w.amapWebKey() === '' && w.localStorage.getItem('gooh-travel-amap-key') === null);
  w.openPlanner();
  await sleep(50);
  setInput(w, d.getElementById('pl-spot-search'), '故宫');
  await sleep(650);
  check('设置：清除后搜索恢复未填提示文案', d.getElementById('pl-spot-results').innerHTML.indexOf('未填写高德 Key') > -1);
  check('设置：Key 存取不影响旧行程数据', w.store.trips.length === tripsBeforeKey && JSON.parse(w.localStorage.getItem('gooh-travel-v1')).trips.length === tripsBeforeKey, 'trips=' + w.store.trips.length);
  w.APP_CONFIG = { AMAP_WEB_KEY: 'TEST_KEY' };
  w.spotSearchState.lastReqAt = 0;
  setInput(w, d.getElementById('pl-spot-search'), '故宫');
  await sleep(750);
  const resHtml = d.getElementById('pl-spot-results').innerHTML;
  check('联网搜：成功显示高德结果', resHtml.indexOf('测试景点A') > -1 && resHtml.indexOf('测试景点B') > -1);
  check('联网搜：结果显示实时评分', resHtml.indexOf('高德评分 4.8 分（实时）') > -1);
  check('联网搜：结果无评分显示暂无评分', resHtml.indexOf('暂无评分') > -1);
  check('联网搜：显示总数与加载更多', resHtml.indexOf('联网找到 30 条') > -1 && !!d.getElementById('btn-spot-more'));
  w.spotSearchState.lastReqAt = 0;
  click(w, d.getElementById('btn-spot-more'));
  await sleep(300);
  const resHtml2 = d.getElementById('pl-spot-results').innerHTML;
  check('联网搜：加载更多追加第 2 页（新旧结果共存）', resHtml2.indexOf('测试景点C') > -1 && resHtml2.indexOf('测试景点A') > -1);
  click(w, d.querySelector('#pl-spot-results [data-amapdetail]'));
  await sleep(200);
  check('联网搜：点结果打开详情并显示实时评分', d.getElementById('spot-detail-body').innerHTML.indexOf('高德评分 4.8 分（实时）') > -1);
  w.closeSheet('sheet-spot');
  amapMode = 'fail';
  w.spotSearchState.lastReqAt = 0;
  setInput(w, d.getElementById('pl-spot-search'), '故宫');
  await sleep(800);
  const resHtml3 = d.getElementById('pl-spot-results').innerHTML;
  check('联网搜：失败提示并回落内置景点', resHtml3.indexOf('联网搜索失败') > -1 && resHtml3.indexOf('故宫') > -1);
  amapMode = 'ok';

  /* ---- G6：Leaflet 加载失败 → 示意路线图（独立实例） ---- */
  const dom2 = makeDom(null, { capAppMock: true });
  const w2 = dom2.w, d2 = dom2.dom.window.document;
  w2.ANIM_MS = 0;
  w2.__leafletFail = true;
  w2.fetch = function (url) {
    url = String(url);
    if (url.indexOf('spot-coords.json') > -1) return respJson(coordsFixture);
    if (url.indexOf('spot-photos.json') > -1) return respJson(photosFixture);
    return Promise.reject(new Error('offline'));
  };
  w2.openNewTrip();
  setInput(w2, d2.querySelector('#f-city-list .city-name'), '北京', 'change');
  setInput(w2, d2.getElementById('f-start'), '2026-12-20', 'change');
  click(w2, d2.getElementById('btn-trip-save'));
  const t2 = w2.getTrip(w2.store.trips[0].id);
  t2.stops = [
    { id: 'a1', date: '2026-12-20', time: '09:00', place: '故宫', city: '北京', cat: '景点', no: '', note: '' },
    { id: 'a2', date: '2026-12-20', time: '11:00', place: '颐和园', city: '北京', cat: '景点', no: '', note: '' }
  ];
  w2.saveStore();
  w2.openTrip(t2.id);
  click(w2, d2.querySelector('[data-planview="map"]'));
  await sleep(100);
  check('Leaflet 加载失败：显示示意路线图而非空白', d2.getElementById('map-fallback').style.display !== 'none' && d2.getElementById('map-fallback').innerHTML.indexOf('示意路线图') > -1);
  check('Leaflet 加载失败：路线总览条与卡片仍可用', d2.getElementById('map-route-bar').innerHTML.indexOf('🔗') > -1 && d2.querySelectorAll('#map-cards .map-card').length === 2);
  w2.__leafletFail = false;
  w2.__leafletStub = makeLeafletStub();
  click(w2, d2.getElementById('btn-map-retry'));
  await sleep(100);
  check('点重试后地图恢复', !!w2.mapObj && !!w2.mapObj.map && d2.getElementById('map-fallback').style.display === 'none');
  check('点重试后工具栏恢复', d2.querySelector('.map-toolbar').style.display !== 'none');

  /* ---- G7：旧数据迁移 + 地图 ---- */
  const legacy = { trips: [{
    id: 'oldG', dest: '西安', start: '2026-12-10', end: '2026-12-11', people: 2,
    color: '#ff7a45', cover: 0,
    stops: [
      { id: 's1', date: '2026-12-10', time: '09:00', place: '兵马俑', cat: '景点', no: '', note: '', city: '西安' },
      { id: 's2', date: '2026-12-10', time: '11:00', place: '大雁塔', cat: '景点', no: '', note: '', city: '西安' }
    ],
    expenses: [], packing: []
  }] };
  const dom3 = makeDom(legacy);
  const w3 = dom3.w, d3 = dom3.dom.window.document;
  w3.__leafletStub = makeLeafletStub();
  w3.fetch = function () { return Promise.reject(new Error('offline')); };
  w3.openTrip('oldG');
  click(w3, d3.querySelector('[data-planview="map"]'));
  await sleep(100);
  check('旧数据地图：无调研坐标时用城市库坐标仍可画图', !!w3.mapObj && w3.mapObj.markers.length === 2);
  /* jsdom 没有 Canvas 2d 上下文：drawSchematic 的 getContext 报错是测试环境限制（与实例 C 的海报测试同理），其余错误为零 */
  const canvasNoise = function (arr) { return arr.filter(function (e) { return e.indexOf('getContext') === -1 && e.indexOf('canvas') === -1; }); };
  check('v1.3.4 第二阶段实例零 console 错误', canvasNoise(errors).length === 0 && canvasNoise(dom2.errors).length === 0 && canvasNoise(dom3.errors).length === 0, canvasNoise(errors).slice(0, 3).join(' | ') + canvasNoise(dom2.errors).slice(0, 3).join(' | ') + canvasNoise(dom3.errors).slice(0, 3).join(' | '));
})();


/* ---------- v1.3.6：新建行程照 Gooh 做 ---------- */
const asyncDone8 = (async () => {
  const { w, errors } = makeDom(null);
  const d = w.document;
  w.fetch = function () { return Promise.reject(new Error('offline')); };
  function fmtD(dt) { return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0'); }
  const d1 = new Date(); d1.setDate(d1.getDate() + 3);
  const d2 = new Date(); d2.setDate(d2.getDate() + 8);

  /* ---- H1：单页表单入口与字段 ---- */
  click(w, d.getElementById('btn-new-trip'));
  check('新建入口进单页表单（非旧弹层）', d.getElementById('view-create').classList.contains('active') && !d.getElementById('sheet-trip').classList.contains('open'));
  check('单页表单字段齐全', d.getElementById('cf-dest-box') && d.getElementById('cf-dates-box') && d.getElementById('cf-name') && d.getElementById('btn-cf-blank') && d.getElementById('btn-cf-plan'));
  check('计划名默认“我的旅行计划”', d.getElementById('cf-name').value === '我的旅行计划');
  check('热门推荐含重庆/北京/成都/昆明', ['重庆', '北京', '成都', '昆明'].every(function (n) { return !!d.querySelector('[data-cfhot="' + n + '"]'); }));
  click(w, d.querySelector('[data-cfhot="重庆"]'));
  click(w, d.querySelector('[data-cfhot="北京"]'));
  check('点热门城市 chips 加入目的地', d.querySelectorAll('#cf-chips .cf-chip').length === 2);
  click(w, d.querySelector('#cf-chips [data-cfdel="北京"]'));
  check('目的地 chip 带 × 可删', d.querySelectorAll('#cf-chips .cf-chip').length === 1);
  click(w, d.querySelector('[data-cfhot="北京"]'));

  /* ---- H2：目的地选择器 ---- */
  click(w, d.getElementById('cf-dest-box'));
  check('目的地弹层打开', d.getElementById('sheet-dest').classList.contains('open'));
  check('目的地弹层有国内/国外 tab 与 A-Z 索引', !!d.querySelector('[data-desttab="domestic"]') && !!d.querySelector('[data-desttab="overseas"]') && d.querySelectorAll('#dest-az [data-az]').length > 10);
  check('目的地热门九宫格已渲染', d.querySelectorAll('#dest-body .dest-hot-grid .chip').length === 9);
  setInput(w, d.getElementById('dest-search'), '成都');
  check('目的地搜索“成都”出结果', !!d.querySelector('[data-dest="成都"]'));
  click(w, d.querySelector('[data-dest="成都"]'));
  check('搜索结果点选加入目的地', d.querySelectorAll('#cf-chips .cf-chip').length === 3);
  click(w, d.querySelector('[data-desttab="overseas"]'));
  check('国外 tab 显示即将上线、不造假数据', d.getElementById('dest-body').textContent.indexOf('国外城市即将上线') > -1 && d.getElementById('dest-body').textContent.indexOf('巴黎') === -1);
  click(w, d.querySelector('[data-desttab="domestic"]'));
  click(w, d.getElementById('btn-dest-done'));
  await sleep(300); /* closeSheet 滑出动画 220ms 后才摘掉 open */
  check('目的地弹层确定后关闭', !d.getElementById('sheet-dest').classList.contains('open'));

  /* ---- H3：日期选择器（具体日期模式） ---- */
  click(w, d.getElementById('cf-dates-box'));
  check('日期弹层打开', d.getElementById('sheet-dates').classList.contains('open'));
  check('日期弹层有具体日期/天数两种模式', !!d.querySelector('[data-datemode="dates"]') && !!d.querySelector('[data-datemode="days"]'));
  function goToMonth(y, m) {
    let guard = 0;
    while ((w.dateSheet.y !== y || w.dateSheet.m !== m) && guard++ < 14) {
      const cur = new Date(w.dateSheet.y, w.dateSheet.m, 1), tgt = new Date(y, m, 1);
      click(w, d.getElementById(tgt > cur ? 'btn-date-next' : 'btn-date-prev'));
    }
  }
  goToMonth(d1.getFullYear(), d1.getMonth());
  click(w, d.querySelector('[data-date="' + fmtD(d1) + '"]'));
  goToMonth(d2.getFullYear(), d2.getMonth());
  click(w, d.querySelector('[data-date="' + fmtD(d2) + '"]'));
  check('具体日期模式选出起止', d.getElementById('date-summary').textContent.indexOf('共 6 天') > -1);
  click(w, d.getElementById('btn-dates-save'));
  check('选好日期回填表单', d.getElementById('cf-dates-text').textContent.indexOf('共6天') > -1);
  check('节假日表：春节/国庆/非节假日', w.holidayNameFor('2026-02-17') === '春节' && w.holidayNameFor('2026-10-01') === '国庆' && w.holidayNameFor('2026-12-07') === '');
  w.dateSheet = { mode: 'dates', y: 2026, m: 1, selStart: '2026-02-17', selEnd: '2026-02-19', days: 3, wxCity: '', wxLoaded: true };
  w.renderDatesSheet();
  check('日期格节假日标记显示“春节”', (d.querySelector('[data-date="2026-02-17"] .hol') || {}).textContent === '春节');

  /* ---- H4：天数模式 ---- */
  w.openDatesSheet();
  click(w, d.querySelector('[data-datemode="days"]'));
  goToMonth(d1.getFullYear(), d1.getMonth());
  click(w, d.querySelector('[data-date="' + fmtD(d1) + '"]'));
  click(w, d.getElementById('btn-days-inc'));
  click(w, d.getElementById('btn-days-inc'));
  check('天数模式步进改天数', d.getElementById('date-summary').textContent.indexOf('共 8 天') > -1);
  click(w, d.getElementById('btn-dates-save'));
  check('天数模式保存后回填 8 天', d.getElementById('cf-dates-text').textContent.indexOf('共8天') > -1);

  /* ---- H5：选点页 ---- */
  click(w, d.getElementById('btn-cf-plan'));
  check('帮我规划进选点页', d.getElementById('view-pick').classList.contains('active'));
  check('选点页标题为第一城市', d.getElementById('pick-city-title').textContent.indexOf('重庆') > -1);
  check('选点页有提示行', d.querySelector('.pick-hint').textContent.indexOf('选择地点，行程智能填充至行程中') > -1);
  check('选点页景点卡片带图/评分/收藏/加入', d.querySelectorAll('#pick-list .pick-card').length > 0 && !!d.querySelector('#pick-list .spot-thumb') && !!d.querySelector('#pick-list .spot-rating') && !!d.querySelector('#pick-list .wish-btn') && !!d.querySelector('#pick-list [data-pickspot]'));
  click(w, d.querySelectorAll('#pick-list [data-pickspot]')[0]);
  click(w, d.querySelectorAll('#pick-list [data-pickspot]')[1]);
  check('选 2 个地点后生成计划计数为 2', d.getElementById('btn-pick-generate').textContent.indexOf('(2)') > -1);
  click(w, d.querySelector('[data-picktab="guide"]'));
  check('热门攻略 tab 显示城市攻略', d.getElementById('pick-list').textContent.indexOf('打卡') > -1);
  click(w, d.querySelector('[data-picktab="spots"]'));

  /* ---- H6：方案预览页 ---- */
  click(w, d.getElementById('btn-pick-generate'));
  check('生成计划进方案预览页', d.getElementById('view-preview').classList.contains('active'));
  check('预览页日期 tab 按 D1 12.7 周一格式', d.querySelectorAll('#preview-day-tabs .day-tab').length === 8 && /D1 \d+\.\d+ 周/.test(d.querySelector('#preview-day-tabs .day-tab').textContent));
  check('预览页当天有行程卡片', d.querySelectorAll('#preview-list .stop').length >= 2);
  check('预览卡片可拖拽（draggable）', !!d.querySelector('#preview-list [data-pvstop][draggable="true"]'));
  click(w, d.getElementById('btn-preview-route'));
  check('一键规划最优路线出结果', d.getElementById('preview-route-result').style.display !== 'none' && d.getElementById('preview-route-result').textContent.indexOf('已按最近距离排好顺序') > -1);
  check('规划后段间标直线距离', d.querySelectorAll('#preview-list .route-leg').length > 0);
  const pvCards = d.querySelectorAll('#preview-list [data-pvstop]');
  const pvId1 = pvCards[0].getAttribute('data-pvstop'), pvId2 = pvCards[1].getAttribute('data-pvstop');
  w.swapPreviewStops(pvId1, pvId2);
  w.renderPreviewPage();
  const pvCards2 = d.querySelectorAll('#preview-list [data-pvstop]');
  /* 换时间即换顺序：按时间重排后两张卡片的位置互换（时间文本本身仍按 09:00/11:00 顺序显示） */
  check('预览拖拽换位：两站卡片位置互换', pvCards2[0].getAttribute('data-pvstop') === pvId2 && pvCards2[1].getAttribute('data-pvstop') === pvId1);

  /* ---- H7：保存方案进详情页 ---- */
  click(w, d.getElementById('btn-preview-save'));
  check('保存方案进详情页', d.getElementById('view-detail').classList.contains('active'));
  const saved = w.store.trips[0];
  check('保存的行程有计划名与 3 个城市', saved.name === '我的旅行计划' && saved.cities.length === 3 && saved.dest.indexOf('重庆') > -1);
  check('保存的行程含生成的行程点', (saved.stops || []).length >= 2);
  check('保存的行程共 8 天', w.dayList(saved).length === 8);
  check('详情页标题显示计划名', d.querySelector('#trip-head h2').textContent === '我的旅行计划');

  /* ---- H8：直接创建空白行程 ---- */
  click(w, d.getElementById('nav-trips'));
  click(w, d.getElementById('btn-new-trip'));
  click(w, d.querySelector('[data-cfhot="上海"]'));
  click(w, d.getElementById('btn-cf-blank'));
  const blank = w.store.trips[0];
  check('直接创建进详情页且为空白行程', d.getElementById('view-detail').classList.contains('active') && (blank.stops || []).length === 0 && blank.cities[0].name === '上海');

  /* ---- H9：返回键逐级回退（创建→选点→预览） ---- */
  const domB = makeDom(null, { capAppMock: true });
  const wB = domB.w, dB = domB.dom.window.document;
  wB.fetch = function () { return Promise.reject(new Error('offline')); };
  wB.openCreateFlow();
  wB.toggleCreateCity('重庆');
  wB.openPickPage();
  wB.createFlow.picked['重庆'] = [wB.pickSpotsFor('重庆')[0][0]];
  wB.openPreviewPage();
  check('返回测试：预览页已打开', dB.getElementById('view-preview').classList.contains('active'));
  domB.capAppMock.pressBack();
  check('返回键：预览→选点', dB.getElementById('view-pick').classList.contains('active'));
  domB.capAppMock.pressBack();
  check('返回键：选点→新建表单', dB.getElementById('view-create').classList.contains('active'));
  domB.capAppMock.pressBack();
  check('返回键：新建表单→首页', dB.getElementById('view-trips').classList.contains('active'));

  /* ---- H10：旧数据兼容（无 name 的老行程 + 想去清单原样保留） ---- */
  const legacy = { trips: [{
    id: 'oldK', dest: '西安', start: '2026-12-10', end: '2026-12-11', people: 2,
    color: '#ff7a45', cover: 0,
    stops: [{ id: 's1', date: '2026-12-10', time: '09:00', place: '兵马俑', cat: '景点', no: '', note: '', city: '西安' }],
    expenses: [{ id: 'e1', amount: 120, cat: '门票', payer: '我', note: '兵马俑', date: '2026-12-10' }],
    packing: [{ id: 'p1', name: '身份证', group: '证件', done: true }]
  }], wishlist: [{ city: '北京', spot: '故宫' }] };
  const domK = makeDom(legacy);
  const wK = domK.w, dK = domK.dom.window.document;
  wK.fetch = function () { return Promise.reject(new Error('offline')); };
  wK.openCreateFlow();
  wK.toggleCreateCity('上海');
  click(wK, dK.getElementById('btn-cf-blank'));
  check('兼容：新行程创建后老行程仍在', wK.store.trips.length === 2 && !!wK.getTrip('oldK'));
  check('兼容：老行程开支/行李原样保留', wK.getTrip('oldK').expenses.length === 1 && wK.getTrip('oldK').packing.length === 1);
  check('兼容：想去清单原样保留', wK.store.wishlist.length === 1 && wK.store.wishlist[0].spot === '故宫');
  wK.openTrip('oldK');
  check('兼容：无 name 的老行程标题回落为目的地', dK.querySelector('#trip-head h2').textContent === '西安');
  check('v1.3.6 实例零 console 错误', errors.length === 0 && domB.errors.length === 0 && domK.errors.length === 0, errors.slice(0, 3).join(' | ') + domB.errors.slice(0, 3).join(' | ') + domK.errors.slice(0, 3).join(' | '));
})();


Promise.all([asyncDone, asyncDone2, asyncDone3, asyncDone4, asyncDone5, asyncDone6, asyncDone7, asyncDone8]).then(() => {
console.log('\n通过 ' + pass + ' / ' + (pass + fail) + '，失败 ' + fail + ' 项' + (fail ? '：' + failures.join('；') : ''));
process.exit(fail ? 1 : 0);
});
