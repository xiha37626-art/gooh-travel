/* 旅行行程规划 - 单页应用逻辑（纯前端，localStorage 持久化） */
'use strict';

var LS_KEY = 'gooh-travel-v1';
var CAT_ICON = { '景点': '🏞️', '美食': '🍜', '交通': '🚄', '住宿': '🏨', '其他': '📌', '门票': '🎫', '购物': '🛍️', '餐饮': '🍜' };
var PACK_GROUPS = ['证件', '衣物', '电子', '洗漱', '其他'];
var PACK_PRESET = {
  '证件': ['身份证/护照', '机票/车票', '钱包/银行卡', '学生证/优惠证件'],
  '衣物': ['换洗衣物', '外套', '舒适的鞋', '睡衣', '雨具/雨伞'],
  '电子': ['手机充电器', '充电宝', '耳机', '相机'],
  '洗漱': ['牙刷牙膏', '洗面奶', '防晒霜', '纸巾/湿巾'],
  '其他': ['水杯', '常用药品', '零食', '行李牌']
};
var COVER_COLORS = ['#ff7a45', '#3b82f6', '#2fbf71', '#8b5cf6', '#ec4899', '#f59e0b'];
var COVER_EMOJI = ['✈️', '🚄', '🏖️', '🏔️', '🏯', '🌆'];

/* ---------- 数据层 ---------- */
function loadStore() {
  try {
    var raw = localStorage.getItem(LS_KEY);
    if (raw) { var d = JSON.parse(raw); if (d && Array.isArray(d.trips)) return d; }
  } catch (e) { /* 忽略损坏数据 */ }
  return { trips: [] };
}
function saveStore() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(store)); } catch (e) { toast('保存失败：存储空间不足'); }
}
var store = loadStore();
function uid() { return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function getTrip(id) { return store.trips.find(function (t) { return t.id === id; }) || null; }

/* ---------- 日期工具 ---------- */
function parseDate(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
function fmtDate(d) {
  var y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
  return y + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
}
function dayLabel(dateStr) {
  var d = parseDate(dateStr);
  var week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 · ' + week;
}
function dayList(trip) {
  var out = [], cur = parseDate(trip.start), end = parseDate(trip.end);
  if (end < cur) end = cur;
  while (cur <= end) { out.push(fmtDate(cur)); cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 1); }
  return out;
}
function tripDays(trip) { return dayList(trip).length; }
function money(n) { return '¥' + (Math.round(n * 100) / 100).toLocaleString('zh-CN'); }

/* ---------- 通用 UI ---------- */
var $ = function (id) { return document.getElementById(id); };
var toastTimer = null;
function toast(msg) {
  var el = $('toast'); el.textContent = msg; el.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.style.display = 'none'; }, 2200);
}
function openSheet(id) { $(id).classList.add('open'); }
function closeSheet(id) { $(id).classList.remove('open'); }
document.querySelectorAll('.sheet').forEach(function (sh) {
  sh.addEventListener('click', function (e) { if (e.target === sh) sh.classList.remove('open'); });
});
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

/* ---------- 状态 ---------- */
var state = { tripId: null, tab: 'plan', day: null, editStopId: null, orderParsed: [], noteParsed: [] };

/* ---------- 旅行列表 ---------- */
function renderTrips() {
  var list = $('trip-list');
  $('trip-empty').style.display = store.trips.length ? 'none' : 'block';
  list.innerHTML = store.trips.map(function (t) {
    var days = dayList(t);
    var stops = (t.stops || []).length;
    var total = (t.expenses || []).reduce(function (s, e) { return s + (+e.amount || 0); }, 0);
    var emoji = COVER_EMOJI[t.cover % COVER_EMOJI.length];
    return '<div class="trip-card" data-id="' + t.id + '">' +
      '<div class="trip-cover" style="background:' + esc(t.color) + '">' + emoji + '</div>' +
      '<div class="trip-info"><h3>' + esc(t.dest) + '</h3>' +
      '<p>' + esc(t.start) + ' → ' + esc(t.end) + ' · ' + days.length + '天 · ' + t.people + '人</p>' +
      '<p><span class="count">' + stops + ' 个行程点</span> · 已记账 ' + money(total) + '</p></div>' +
      '<button class="trip-del" data-del="' + t.id + '" title="删除">🗑️</button></div>';
  }).join('');
  list.querySelectorAll('.trip-card').forEach(function (card) {
    card.addEventListener('click', function (e) {
      if (e.target.closest('[data-del]')) return;
      openTrip(card.getAttribute('data-id'));
    });
  });
  list.querySelectorAll('[data-del]').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var t = getTrip(btn.getAttribute('data-del'));
      if (t && confirm('确定删除「' + t.dest + '」这趟旅行吗？行程、记账和行李都会一起删除。')) {
        store.trips = store.trips.filter(function (x) { return x.id !== t.id; });
        saveStore(); renderTrips(); toast('已删除');
      }
    });
  });
}

var pickedColor = COVER_COLORS[0];
function renderSwatches() {
  $('f-colors').innerHTML = COVER_COLORS.map(function (c) {
    return '<div class="swatch' + (c === pickedColor ? ' on' : '') + '" data-c="' + c + '" style="background:' + c + '"></div>';
  }).join('');
  $('f-colors').querySelectorAll('.swatch').forEach(function (s) {
    s.addEventListener('click', function () { pickedColor = s.getAttribute('data-c'); renderSwatches(); });
  });
}
function openNewTrip() {
  var today = fmtDate(new Date());
  var tmr = new Date(); tmr.setDate(tmr.getDate() + 2);
  $('f-dest').value = ''; $('f-start').value = today; $('f-end').value = fmtDate(tmr);
  $('f-people').value = 2; pickedColor = COVER_COLORS[0]; renderSwatches();
  openSheet('sheet-trip');
}
function saveTrip() {
  var dest = $('f-dest').value.trim();
  var start = $('f-start').value, end = $('f-end').value;
  var people = Math.max(1, parseInt($('f-people').value, 10) || 1);
  if (!dest) { toast('请填写目的地'); return; }
  if (!start || !end) { toast('请选择出发和返回日期'); return; }
  if (end < start) { toast('返回日期不能早于出发日期'); return; }
  var trip = {
    id: uid(), dest: dest, start: start, end: end, people: people,
    color: pickedColor, cover: Math.floor(Math.random() * COVER_EMOJI.length),
    stops: [], expenses: [], packing: []
  };
  store.trips.unshift(trip);
  saveStore(); closeSheet('sheet-trip'); renderTrips();
  toast('旅行已创建');
  openTrip(trip.id);
}

/* ---------- 旅行详情 ---------- */
function openTrip(id) {
  var t = getTrip(id); if (!t) return;
  state.tripId = id; state.tab = 'plan';
  state.day = dayList(t)[0];
  showView('view-detail');
  renderDetail();
}
function showView(id) {
  document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
  $(id).classList.add('active');
  $('nav-trips').classList.toggle('on', id === 'view-trips');
  $('nav-new').classList.toggle('on', id === 'view-detail');
  window.scrollTo(0, 0);
}
function renderDetail() {
  var t = getTrip(state.tripId); if (!t) { showView('view-trips'); return; }
  var days = dayList(t);
  if (!state.day || days.indexOf(state.day) === -1) state.day = days[0];
  var total = (t.expenses || []).reduce(function (s, e) { return s + (+e.amount || 0); }, 0);
  var stops = (t.stops || []).length;
  var done = (t.packing || []).filter(function (p) { return p.done; }).length;
  $('trip-head').innerHTML =
    '<h2>' + esc(t.dest) + '</h2>' +
    '<p>' + esc(t.start) + ' → ' + esc(t.end) + ' · ' + days.length + '天 · ' + t.people + '人</p>' +
    '<div class="stat-row">' +
    '<div class="stat"><b>' + stops + '</b><span>行程点</span></div>' +
    '<div class="stat"><b>' + money(total) + '</b><span>已花费</span></div>' +
    '<div class="stat"><b>' + done + '/' + (t.packing || []).length + '</b><span>行李已备</span></div>' +
    '</div>';
  document.querySelectorAll('.tabs .tab').forEach(function (b) {
    b.classList.toggle('on', b.getAttribute('data-tab') === state.tab);
  });
  ['plan', 'expense', 'packing', 'tools'].forEach(function (k) {
    $('tab-' + k).style.display = state.tab === k ? 'block' : 'none';
  });
  if (state.tab === 'plan') renderPlan(t, days);
  if (state.tab === 'expense') renderExpense(t);
  if (state.tab === 'packing') renderPacking(t);
  if (state.tab === 'tools') renderTools(t, days);
}
function switchTab(tab) { state.tab = tab; renderDetail(); }

/* ---------- 行程页签 ---------- */
function renderPlan(t, days) {
  $('day-tabs').innerHTML = days.map(function (d, i) {
    return '<button class="day-tab' + (d === state.day ? ' on' : '') + '" data-day="' + d + '">D' + (i + 1) + ' ' + dayLabel(d) + '</button>';
  }).join('');
  $('day-tabs').querySelectorAll('.day-tab').forEach(function (b) {
    b.addEventListener('click', function () { state.day = b.getAttribute('data-day'); renderDetail(); });
  });
  var stops = (t.stops || []).filter(function (s) { return s.date === state.day; })
    .sort(function (a, b) { return (a.time || '').localeCompare(b.time || ''); });
  $('plan-empty').style.display = stops.length ? 'none' : 'block';
  $('timeline').innerHTML = stops.map(function (s) {
    return '<div class="stop">' +
      '<span class="time">' + esc(s.time || '') + '</span>' +
      '<h4>' + (CAT_ICON[s.cat] || '📌') + ' ' + esc(s.place) + '</h4>' +
      (s.note ? '<div class="note">' + esc(s.note) + '</div>' : '') +
      '<div class="meta"><span class="tag">' + esc(s.cat) + '</span>' +
      (s.no ? '<span class="train-no">' + esc(s.no) + '</span>' : '') +
      '<span class="stop-actions">' +
      '<button class="mini-btn" data-edit="' + s.id + '">✏️</button>' +
      '<button class="mini-btn" data-delstop="' + s.id + '">🗑️</button>' +
      '</span></div></div>';
  }).join('');
  $('timeline').querySelectorAll('[data-edit]').forEach(function (b) {
    b.addEventListener('click', function () { openStopSheet(b.getAttribute('data-edit')); });
  });
  $('timeline').querySelectorAll('[data-delstop]').forEach(function (b) {
    b.addEventListener('click', function () {
      t.stops = t.stops.filter(function (s) { return s.id !== b.getAttribute('data-delstop'); });
      saveStore(); renderDetail(); toast('已删除');
    });
  });
}
function openStopSheet(editId) {
  var t = getTrip(state.tripId); if (!t) return;
  state.editStopId = editId || null;
  if (editId) {
    var s = (t.stops || []).find(function (x) { return x.id === editId; });
    if (!s) return;
    $('stop-sheet-title').textContent = '编辑地点';
    $('s-time').value = s.time || '09:00'; $('s-cat').value = s.cat;
    $('s-place').value = s.place; $('s-no').value = s.no || ''; $('s-note').value = s.note || '';
  } else {
    $('stop-sheet-title').textContent = '添加地点';
    $('s-time').value = '09:00'; $('s-cat').value = '景点';
    $('s-place').value = ''; $('s-no').value = ''; $('s-note').value = '';
  }
  openSheet('sheet-stop');
}
function saveStop() {
  var t = getTrip(state.tripId); if (!t) return;
  var place = $('s-place').value.trim();
  if (!place) { toast('请填写地点名称'); return; }
  var data = {
    time: $('s-time').value || '09:00',
    cat: $('s-cat').value,
    place: place,
    no: $('s-no').value.trim().toUpperCase(),
    note: $('s-note').value.trim()
  };
  if (state.editStopId) {
    var s = (t.stops || []).find(function (x) { return x.id === state.editStopId; });
    if (s) Object.assign(s, data);
  } else {
    t.stops = t.stops || [];
    t.stops.push(Object.assign({ id: uid(), date: state.day }, data));
  }
  saveStore(); closeSheet('sheet-stop'); renderDetail(); toast('已保存');
}

/* ---------- 记账页签 ---------- */
function renderExpense(t) {
  var list = t.expenses || [];
  var total = list.reduce(function (s, e) { return s + (+e.amount || 0); }, 0);
  var days = Math.max(1, tripDays(t));
  $('expense-total').innerHTML =
    '<div class="big">' + money(total) + '</div>' +
    '<p>人均 ' + money(total / Math.max(1, t.people)) + ' · 日均 ' + money(total / days) + ' · 共 ' + list.length + ' 笔</p>';
  var cats = {};
  list.forEach(function (e) { cats[e.cat] = (cats[e.cat] || 0) + (+e.amount || 0); });
  var order = Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a]; });
  $('expense-breakdown').innerHTML = total > 0
    ? order.map(function (c) {
        var pct = Math.round(cats[c] / total * 100);
        return '<div class="row"><span>' + (CAT_ICON[c] || '📌') + ' ' + esc(c) + '</span><span>' + money(cats[c]) + ' · ' + pct + '%</span></div>' +
          '<div class="bar"><i style="width:' + pct + '%"></i></div>';
      }).join('')
    : '<p style="color:var(--muted);font-size:13px">还没有分类数据</p>';
  $('expense-empty').style.display = list.length ? 'none' : 'block';
  $('expense-list').innerHTML = list.slice().reverse().map(function (e) {
    return '<div class="expense-row"><span class="cat">' + (CAT_ICON[e.cat] || '📌') + '</span>' +
      '<div class="info"><b>' + esc(e.note || e.cat) + '</b><span>' + esc(e.cat) + ' · ' + esc(e.payer || '我') + '付款 · ' + esc(e.date || '') + '</span></div>' +
      '<span class="amount">' + money(+e.amount || 0) + '</span>' +
      '<button class="mini-btn" data-delexp="' + e.id + '">🗑️</button></div>';
  }).join('');
  $('expense-list').querySelectorAll('[data-delexp]').forEach(function (b) {
    b.addEventListener('click', function () {
      t.expenses = t.expenses.filter(function (e) { return e.id !== b.getAttribute('data-delexp'); });
      saveStore(); renderDetail(); toast('已删除');
    });
  });
}
function saveExpense() {
  var t = getTrip(state.tripId); if (!t) return;
  var amount = parseFloat($('e-amount').value);
  if (!amount || amount <= 0) { toast('请填写正确的金额'); return; }
  t.expenses = t.expenses || [];
  t.expenses.push({
    id: uid(), amount: amount, cat: $('e-cat').value,
    payer: $('e-payer').value.trim() || '我',
    note: $('e-note').value.trim(),
    date: fmtDate(new Date())
  });
  saveStore(); closeSheet('sheet-expense'); renderDetail(); toast('已记账 ' + money(amount));
}

/* ---------- 行李页签 ---------- */
function renderPacking(t) {
  var list = t.packing || [];
  var done = list.filter(function (p) { return p.done; }).length;
  $('pack-progress').innerHTML = '已准备 <b>' + done + '/' + list.length + '</b> 件' + (list.length ? ' · ' + Math.round(done / list.length * 100) + '%' : '');
  if (!list.length) {
    $('pack-list').innerHTML = '<div class="empty"><span class="big">🎒</span>行李清单是空的<br>点“一键加入常用清单”快速生成</div>';
    return;
  }
  $('pack-list').innerHTML = PACK_GROUPS.map(function (g) {
    var items = list.map(function (p, i) { return { p: p, i: i }; }).filter(function (x) { return x.p.group === g; });
    if (!items.length) return '';
    return '<div class="pack-group"><h4>' + esc(g) + '（' + items.filter(function (x) { return x.p.done; }).length + '/' + items.length + '）</h4>' +
      items.map(function (x) {
        return '<label class="pack-item' + (x.p.done ? ' done' : '') + '">' +
          '<input type="checkbox" data-pack="' + x.p.id + '"' + (x.p.done ? ' checked' : '') + '>' +
          '<span>' + esc(x.p.name) + '</span></label>';
      }).join('') + '</div>';
  }).join('');
  $('pack-list').querySelectorAll('[data-pack]').forEach(function (cb) {
    cb.addEventListener('change', function () {
      var item = list.find(function (p) { return p.id === cb.getAttribute('data-pack'); });
      if (item) { item.done = cb.checked; saveStore(); renderDetail(); }
    });
  });
}
function addPackPreset() {
  var t = getTrip(state.tripId); if (!t) return;
  t.packing = t.packing || [];
  var have = {};
  t.packing.forEach(function (p) { have[p.group + '|' + p.name] = true; });
  var added = 0;
  PACK_GROUPS.forEach(function (g) {
    PACK_PRESET[g].forEach(function (name) {
      if (!have[g + '|' + name]) { t.packing.push({ id: uid(), name: name, group: g, done: false }); added++; }
    });
  });
  saveStore(); renderDetail();
  toast(added ? '已加入 ' + added + ' 件常用物品' : '常用清单里的物品都已经有了');
}
function savePackItem() {
  var t = getTrip(state.tripId); if (!t) return;
  var name = $('p-name').value.trim();
  if (!name) { toast('请填写物品名称'); return; }
  t.packing = t.packing || [];
  t.packing.push({ id: uid(), name: name, group: $('p-group').value, done: false });
  saveStore(); closeSheet('sheet-pack'); renderDetail(); toast('已加入行李清单');
}

/* ---------- AI 生成行程（本地模板，无服务器） ---------- */
var CITY_TEMPLATES = {
  '重庆': [
    [['08:30', '解放碑', '景点', '', '重庆地标，先打卡再逛街'], ['10:00', '洪崖洞', '景点', '', '白天看江景，晚上再来一次夜景'], ['12:00', '八一路好吃街', '美食', '', '小面、酸辣粉都尝尝'], ['14:30', '长江索道', '交通', '', '横渡长江，单程约20元'], ['16:30', '李子坝轻轨穿楼', '景点', '', '观景平台拍照'], ['19:00', '洪崖洞夜景', '景点', '', '亮灯后最出片']],
    [['09:00', '磁器口古镇', '景点', '', '老街慢慢逛'], ['12:00', '陈麻花', '美食', '', '磁器口必吃'], ['14:00', '白公馆 / 渣滓洞', '景点', '', '红色景点，约2小时'], ['17:00', '南山一棵树观景台', '景点', '', '俯瞰重庆夜景'], ['19:30', '南滨路火锅', '美食', '', '江景火锅，记得提前排队']],
    [['09:30', '大足石刻', '景点', '', '世界文化遗产，半天'], ['13:00', '邮亭鲫鱼', '美食', '', '大足特色'], ['16:00', '返回市区', '交通', 'D字头动车', '约1小时车程'], ['18:00', '观音桥步行街', '其他', '', '逛街买手信']]
  ],
  '成都': [
    [['09:00', '宽窄巷子', '景点', '', '老成都风貌'], ['12:00', '冒椒火辣', '美食', '', '排队名店'], ['14:00', '武侯祠', '景点', '', '三国文化'], ['16:30', '锦里', '景点', '', '古街小吃'], ['19:00', '玉林路小酒馆', '美食', '', '民谣氛围']],
    [['08:00', '大熊猫繁育研究基地', '景点', '', '早上去熊猫最活跃'], ['12:00', '夫妻肺片', '美食', '', '老字号'], ['14:30', '杜甫草堂', '景点', '', '诗圣故居'], ['17:00', '人民公园掏耳朵', '其他', '', '体验成都慢生活'], ['19:30', '建设路小吃街', '美食', '', '学生党美食聚集地']],
    [['09:00', '都江堰', '景点', '', '水利工程奇观'], ['13:00', '南桥', '景点', '', '蓝眼泪打卡地'], ['15:00', '青城山', '景点', '', '道教名山'], ['18:30', '返回成都', '交通', 'C字头城际', '约30分钟']]
  ],
  '上海': [
    [['09:00', '外滩', '景点', '', '万国建筑群'], ['11:00', '南京路步行街', '景点', '', '中华第一街'], ['13:00', '城隍庙小吃', '美食', '', '南翔小笼、生煎'], ['15:00', '豫园', '景点', '', '江南园林'], ['18:00', '陆家嘴夜景', '景点', '', '三件套亮灯']],
    [['09:30', '上海博物馆', '景点', '', '免费，记得预约'], ['12:30', '本帮菜', '美食', '', '红烧肉、响油鳝丝'], ['14:30', '田子坊', '景点', '', '石库门创意街区'], ['17:00', '武康路', '景点', '', '网红马路'], ['19:00', '新天地', '美食', '', '石库门里的餐厅酒吧']],
    [['10:00', '迪士尼乐园', '景点', '', '建议玩一整天'], ['20:00', '烟花秀', '景点', '', '提前占位置']]
  ],
  '北京': [
    [['08:00', '天安门广场', '景点', '', '看升旗要早起'], ['09:00', '故宫', '景点', '', '提前预约，约4小时'], ['13:00', '王府井小吃街', '美食', '', '老北京小吃'], ['15:30', '景山公园', '景点', '', '俯瞰故宫全景'], ['18:00', '簋街', '美食', '', '麻小一条街']],
    [['08:00', '八达岭长城', '景点', '', '不到长城非好汉'], ['13:00', '庆丰包子', '美食', '', '二两猪肉大葱'], ['15:00', '颐和园', '景点', '', '皇家园林'], ['18:30', '什刹海', '景点', '', '胡同夜色']],
    [['09:00', '天坛', '景点', '', '祈年殿'], ['11:30', '雍和宫', '景点', '', '香火很旺'], ['14:00', '南锣鼓巷', '景点', '', '最文艺的胡同'], ['16:30', '鼓楼', '景点', '', '登楼看中轴线'], ['19:00', '后海酒吧街', '其他', '', '夜生活']]
  ],
  '西安': [
    [['09:00', '兵马俑', '景点', '', '世界第八大奇迹'], ['13:00', '回民街', '美食', '', '羊肉泡馍、肉夹馍'], ['15:30', '大雁塔', '景点', '', '大慈恩寺'], ['18:00', '大唐不夜城', '景点', '', '夜景必看'], ['20:00', '音乐喷泉', '景点', '', '亚洲最大音乐喷泉']],
    [['09:00', '西安城墙', '景点', '', '可以骑单车'], ['12:00', '羊肉泡馍', '美食', '', '自己掰馍'], ['14:00', '陕西历史博物馆', '景点', '', '免费，提前预约'], ['17:00', '钟鼓楼', '景点', '', '登楼看古城'], ['19:00', '永兴坊', '美食', '', '陕西小吃一条街']],
    [['09:00', '华清池', '景点', '', '杨贵妃沐浴处'], ['13:00', '临潼石榴', '美食', '', '当地特产'], ['15:00', '骊山', '景点', '', '烽火戏诸侯'], ['17:30', '返回西安', '交通', '', '约1小时']]
  ],
  '杭州': [
    [['09:00', '西湖断桥', '景点', '', '白娘子传说'], ['11:00', '白堤', '景点', '', '湖边漫步'], ['13:00', '楼外楼', '美食', '', '西湖醋鱼'], ['15:00', '灵隐寺', '景点', '', '济公出家地'], ['18:00', '雷峰塔夜景', '景点', '', '登塔看西湖夜色']],
    [['09:30', '龙井村', '景点', '', '茶园风光'], ['12:00', '知味观', '美食', '', '杭帮菜'], ['14:00', '西溪湿地', '景点', '', '电影《非诚勿扰》取景地'], ['17:00', '河坊街', '景点', '', '老街'], ['19:00', '南宋御街', '其他', '', '夜市']],
    [['10:00', '千岛湖', '景点', '', '湖光山色'], ['16:00', '返回杭州', '交通', '', '约2小时车程']]
  ],
  '大理': [
    [['09:00', '大理古城', '景点', '', '洋人街、复兴路'], ['12:00', '喜洲粑粑', '美食', '', '大理特色小吃'], ['14:00', '洱海骑行', '景点', '', '租电动车环洱海'], ['17:00', '崇圣寺三塔', '景点', '', '大理地标'], ['19:00', '洋人街', '美食', '', '西餐酒吧一条街']],
    [['09:00', '苍山索道', '景点', '', '登高望洱海'], ['13:00', '白族三道茶', '美食', '', '一苦二甜三回味'], ['15:00', '喜洲古镇', '景点', '', '白族民居'], ['18:00', '洱海日落', '景点', '', '日落时分最美']],
    [['09:00', '双廊古镇', '景点', '', '洱海边的古镇'], ['12:00', '海景餐厅', '美食', '', '洱海边吃饭'], ['15:00', '小普陀', '景点', '', '洱海小岛'], ['17:00', '返回大理', '交通', '', '约1小时']]
  ],
  '广州': [
    [['09:00', '沙面岛', '景点', '', '欧陆风情建筑'], ['11:00', '上下九步行街', '景点', '', '老广州'], ['13:00', '陶陶居早茶', '美食', '', '百年茶楼'], ['15:00', '陈家祠', '景点', '', '岭南建筑'], ['18:00', '珠江夜游', '景点', '', '夜游珠江']],
    [['09:30', '广州塔', '景点', '', '小蛮腰'], ['12:30', '点都德', '美食', '', '网红早茶'], ['14:30', '广东省博物馆', '景点', '', '免费，提前预约'], ['17:00', '花城广场', '景点', '', '城市客厅'], ['19:00', '天河城', '其他', '', '购物']],
    [['10:00', '长隆野生动物世界', '景点', '', '亲子必去'], ['18:00', '返回市区', '交通', '', '地铁直达']]
  ]
};
function genericTemplate(dest) {
  return [
    [['09:00', dest + '地标打卡', '景点', '', '先去最出名的地标'], ['12:00', '当地特色午餐', '美食', '', '问问本地人推荐'], ['14:00', dest + '老街漫步', '景点', '', '慢慢逛'], ['17:00', dest + '观景点看日落', '景点', '', '日落时分'], ['19:00', '夜市小吃', '美食', '', '夜市觅食']],
    [['09:00', dest + '博物馆', '景点', '', '了解当地历史'], ['12:00', '特色餐厅', '美食', '', '招牌菜'], ['15:00', dest + '公园', '景点', '', '休闲一下午'], ['18:00', '当地夜市', '美食', '', '夜生活']],
    [['09:30', '周边一日游', '景点', '', '包车或跟团'], ['13:00', '农家菜', '美食', '', '乡土味'], ['16:00', '返程', '交通', '', '收拾行李返程']]
  ];
}
function aiGenerate() {
  var t = getTrip(state.tripId); if (!t) return;
  var days = dayList(t);
  if ((t.stops || []).length && !confirm('已有 ' + t.stops.length + ' 个行程点，生成将清空并替换全部行程，确定吗？')) return;
  var pace = $('ai-pace').value, pref = $('ai-pref').value;
  var tpl = CITY_TEMPLATES[t.dest] || genericTemplate(t.dest);
  var stops = [];
  days.forEach(function (date, di) {
    var dayTpl = tpl[di % tpl.length];
    var items = dayTpl.slice();
    if (pace === 'relaxed') items = items.slice(0, 4);
    if (pace === 'fast') items = items.concat([['21:00', '夜游 / 夜市', '其他', '', '特种兵加场']]);
    if (pref === 'sight') {
      var foodSeen = false;
      items = items.filter(function (it) {
        if (it[2] !== '美食') return true;
        if (foodSeen) return false; foodSeen = true; return true;
      });
    }
    if (pref === 'food') {
      var sightSeen = false;
      items = items.filter(function (it) {
        if (it[2] !== '景点') return true;
        if (sightSeen) return false; sightSeen = true; return true;
      });
    }
    items.forEach(function (it) {
      stops.push({ id: uid(), date: date, time: it[0], place: it[1], cat: it[2], no: it[3] || '', note: it[4] || '' });
    });
  });
  t.stops = stops;
  saveStore();
  state.day = days[0]; state.tab = 'plan'; renderDetail();
  toast('已生成 ' + stops.length + ' 个行程点（本地模板，可逐条修改）');
}

/* ---------- 导入订单（正则解析） ---------- */
var CN_NUM = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
function parseOrderText(text) {
  var items = [];
  var lines = text.split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean);
  lines.forEach(function (line) {
    var train = line.match(/\b([DGCKTZ]\d{1,4})\b/);
    var flight = line.match(/\b([A-Z]{2}\d{3,4})\b/);
    var no = train ? train[1] : (flight ? flight[1] : '');
    var times = line.match(/(\d{1,2})[:：](\d{2})/g) || [];
    var time = times.length ? times[0].replace('：', ':') : '';
    var route = line.match(/([\u4e00-\u9fa5]{2,8}?)\s*(?:→|->|到|—)\s*([\u4e00-\u9fa5]{2,8}?)(?:\s|[，,。；;]|$)/);
    var from = route ? route[1].replace(/站$/, '') : '';
    var to = route ? route[2].replace(/站$/, '') : '';
    if (!no && !route) return;
    var place = from && to ? from + ' → ' + to : (no ? no + '次列车' : '行程');
    items.push({
      time: time || '08:00',
      place: place,
      cat: '交通',
      no: no,
      note: line.length > 40 ? line.slice(0, 40) + '…' : line,
      checked: true
    });
  });
  return items;
}
function renderOrderPreview() {
  var box = $('order-preview');
  if (!state.orderParsed.length) { box.innerHTML = ''; $('btn-order-add').style.display = 'none'; return; }
  box.innerHTML = '<h3>识别结果（勾选要加入的）</h3>' + state.orderParsed.map(function (it, i) {
    return '<label class="preview-item"><input type="checkbox" data-op="' + i + '"' + (it.checked ? ' checked' : '') + '>' +
      '<span class="pinfo"><b>' + esc(it.time) + ' · ' + esc(it.place) + '</b>' +
      (it.no ? ' <span class="train-no">' + esc(it.no) + '</span>' : '') +
      '<br><span style="color:var(--muted);font-size:12px">' + esc(it.note) + '</span></span></label>';
  }).join('');
  box.querySelectorAll('[data-op]').forEach(function (cb) {
    cb.addEventListener('change', function () { state.orderParsed[+cb.getAttribute('data-op')].checked = cb.checked; });
  });
  $('btn-order-add').style.display = 'block';
}
function addOrderItems() {
  var t = getTrip(state.tripId); if (!t) return;
  var day = $('order-day').value;
  var picked = state.orderParsed.filter(function (it) { return it.checked; });
  if (!picked.length) { toast('请先勾选要加入的条目'); return; }
  t.stops = t.stops || [];
  picked.forEach(function (it) {
    t.stops.push({ id: uid(), date: day, time: it.time, place: it.place, cat: '交通', no: it.no, note: it.note });
  });
  saveStore();
  state.orderParsed = []; $('order-text').value = ''; renderOrderPreview();
  state.day = day; state.tab = 'plan'; renderDetail();
  toast('已加入 ' + picked.length + ' 条行程');
}

/* ---------- 笔记转行程 ---------- */
function cnToNum(s) {
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  if (s === '十') return 10;
  var n = 0;
  if (s.indexOf('十') > -1) {
    var parts = s.split('十');
    n = (parts[0] ? CN_NUM[parts[0]] : 1) * 10 + (parts[1] ? CN_NUM[parts[1]] : 0);
  } else { n = CN_NUM[s] || 1; }
  return n;
}
function guessCat(name) {
  if (/吃|餐|火锅|小吃|早茶|美食|面|饺|包子|烧烤|餐厅|食堂/.test(name)) return '美食';
  if (/站|机场|出发|返程|车|机|索道/.test(name)) return '交通';
  if (/酒店|民宿|青旅/.test(name)) return '住宿';
  return '景点';
}
function parseNoteText(text) {
  var items = [];
  var markers = [];
  var re = /第\s*([一二三四五六七八九十\d]+)\s*天/g, m;
  while ((m = re.exec(text)) !== null) markers.push({ day: cnToNum(m[1]), index: m.index, end: m.index + m[0].length });
  var segments = [];
  if (!markers.length) { segments.push({ day: 1, text: text }); }
  else {
    markers.forEach(function (mk, i) {
      var end = i + 1 < markers.length ? markers[i + 1].index : text.length;
      segments.push({ day: mk.day, text: text.slice(mk.end, end) });
    });
  }
  var times = ['09:00', '11:00', '13:00', '15:00', '17:00', '19:00', '21:00'];
  segments.forEach(function (seg) {
    var names = seg.text.split(/[、，,；;\n\/。！!]+/).map(function (s) { return s.trim(); })
      .filter(function (s) { return s.length >= 2 && s.length <= 12 && !/^(第.*天|出发|集合|自由活动)$/.test(s); });
    names.forEach(function (name, i) {
      items.push({ day: seg.day, time: times[i % times.length], place: name, cat: guessCat(name), no: '', note: '来自笔记', checked: true });
    });
  });
  return items;
}
function renderNotePreview() {
  var box = $('note-preview');
  if (!state.noteParsed.length) { box.innerHTML = ''; $('btn-note-add').style.display = 'none'; return; }
  box.innerHTML = '<h3>提取结果（勾选要加入的）</h3>' + state.noteParsed.map(function (it, i) {
    return '<label class="preview-item"><input type="checkbox" data-np="' + i + '"' + (it.checked ? ' checked' : '') + '>' +
      '<span class="pinfo"><b>D' + it.day + ' ' + esc(it.time) + ' · ' + esc(it.place) + '</b> <span class="tag">' + esc(it.cat) + '</span></span></label>';
  }).join('');
  box.querySelectorAll('[data-np]').forEach(function (cb) {
    cb.addEventListener('change', function () { state.noteParsed[+cb.getAttribute('data-np')].checked = cb.checked; });
  });
  $('btn-note-add').style.display = 'block';
}
function addNoteItems() {
  var t = getTrip(state.tripId); if (!t) return;
  var days = dayList(t);
  var picked = state.noteParsed.filter(function (it) { return it.checked; });
  if (!picked.length) { toast('请先勾选要加入的条目'); return; }
  t.stops = t.stops || [];
  picked.forEach(function (it) {
    var date = days[Math.min(Math.max(it.day - 1, 0), days.length - 1)];
    t.stops.push({ id: uid(), date: date, time: it.time, place: it.place, cat: it.cat, no: '', note: it.note });
  });
  saveStore();
  state.noteParsed = []; $('note-text').value = ''; renderNotePreview();
  state.tab = 'plan'; renderDetail();
  toast('已加入 ' + picked.length + ' 条行程');
}
function renderTools(t, days) {
  $('order-day').innerHTML = days.map(function (d, i) {
    return '<option value="' + d + '">D' + (i + 1) + ' ' + dayLabel(d) + '</option>';
  }).join('');
}

/* ---------- 事件绑定 ---------- */
function bind() {
  $('btn-new-trip').addEventListener('click', openNewTrip);
  $('btn-new-trip-2').addEventListener('click', openNewTrip);
  $('nav-trips').addEventListener('click', function () { state.tripId = null; showView('view-trips'); renderTrips(); });
  $('nav-new').addEventListener('click', openNewTrip);

  $('btn-trip-cancel').addEventListener('click', function () { closeSheet('sheet-trip'); });
  $('btn-trip-save').addEventListener('click', saveTrip);

  document.querySelectorAll('.tabs .tab').forEach(function (b) {
    b.addEventListener('click', function () { switchTab(b.getAttribute('data-tab')); });
  });

  $('btn-add-stop').addEventListener('click', function () { openStopSheet(null); });
  $('btn-stop-cancel').addEventListener('click', function () { closeSheet('sheet-stop'); });
  $('btn-stop-save').addEventListener('click', saveStop);

  $('btn-add-expense').addEventListener('click', function () {
    $('e-amount').value = ''; $('e-cat').value = '餐饮';
    $('e-payer').value = '我'; $('e-note').value = '';
    openSheet('sheet-expense');
  });
  $('btn-expense-cancel').addEventListener('click', function () { closeSheet('sheet-expense'); });
  $('btn-expense-save').addEventListener('click', saveExpense);

  $('btn-pack-preset').addEventListener('click', addPackPreset);
  $('btn-pack-add').addEventListener('click', function () { $('p-name').value = ''; openSheet('sheet-pack'); });
  $('btn-pack-cancel').addEventListener('click', function () { closeSheet('sheet-pack'); });
  $('btn-pack-save').addEventListener('click', savePackItem);

  $('btn-ai-generate').addEventListener('click', aiGenerate);

  $('btn-order-parse').addEventListener('click', function () {
    var text = $('order-text').value.trim();
    if (!text) { toast('请先粘贴订单文字'); return; }
    state.orderParsed = parseOrderText(text);
    if (!state.orderParsed.length) { toast('没有识别到车次、航班或城市，换一段更完整的订单文字试试'); return; }
    renderOrderPreview();
    toast('识别到 ' + state.orderParsed.length + ' 条');
  });
  $('btn-order-add').addEventListener('click', addOrderItems);

  $('btn-note-parse').addEventListener('click', function () {
    var text = $('note-text').value.trim();
    if (!text) { toast('请先粘贴笔记文字'); return; }
    state.noteParsed = parseNoteText(text);
    if (!state.noteParsed.length) { toast('没有提取到地点，试试用“第1天：地点1、地点2”这样的格式'); return; }
    renderNotePreview();
    toast('提取到 ' + state.noteParsed.length + ' 个地点');
  });
  $('btn-note-add').addEventListener('click', addNoteItems);
}

/* ---------- 启动 ---------- */
bind();
renderTrips();
