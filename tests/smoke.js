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
  w.openTrip('old1');
  check('旧行程能正常打开详情页', d.getElementById('view-detail').classList.contains('active'));
  check('旧数据实例零 console 错误', errors.length === 0, errors.slice(0, 3).join(' | '));
}

console.log('\n通过 ' + pass + ' / ' + (pass + fail) + '，失败 ' + fail + ' 项' + (fail ? '：' + failures.join('；') : ''));
process.exit(fail ? 1 : 0);
