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
var COVER_COLORS = ['#0d9488', '#3b82f6', '#2fbf71', '#8b5cf6', '#ec4899', '#f59e0b'];
var COVER_EMOJI = ['✈️', '🚄', '🏖️', '🏔️', '🏯', '🌆'];
/* ---------- v1.3.1：预算分类 / 天气文案 ---------- */
var BUDGET_CATS = ['交通', '住宿', '餐饮', '门票', '其他'];
function mapExpenseCat(cat) {
  if (cat === '交通') return '交通';
  if (cat === '住宿') return '住宿';
  if (cat === '餐饮' || cat === '美食') return '餐饮';
  if (cat === '门票' || cat === '景点') return '门票';
  return '其他';
}
/* ---------- 城市库见 www/cities.js（tools/gen-cities.js 生成：45 重点城 + 全国地级市 + 主要县城，共 1700+ 地名） ---------- */

/* ---------- 地理 / 路线工具（本地计算，全部为估算） ---------- */
function cityInfo(name) {
  if (CITY_DB[name]) return CITY_DB[name];
  var r = resolveCity(name);
  if (r.info) return r.info;
  return { lat: null, lng: null, days: 2, spots: genericSpots(name), generic: true };
}
function cityIsGeneric(name) {
  var r = resolveCity(name);
  return r.generic || !CITY_DB[name];
}
function suggestedDays(name) { var c = cityInfo(name); return c ? c.days : 2; }
function cityNeedsPermit(name) { var c = cityInfo(name); return !!(c && c.permit); }
function haversineKm(lat1, lng1, lat2, lng2) {
  var R = 6371, dLat = (lat2 - lat1) * Math.PI / 180, dLng = (lng2 - lng1) * Math.PI / 180;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}
/* 最近邻贪心：从出发城市（或第一个城市）出发，每次去最近的下一个城市 */
function smartSortCities(names, originName) {
  var known = names.filter(function (n) { return !!CITY_DB[n]; });
  var unknown = names.filter(function (n) { return !cityInfo(n); });
  var ordered = [], totalKm = 0, cur = cityInfo(originName) || null;
  var remaining = known.slice();
  while (remaining.length) {
    var best = null, bestD = Infinity;
    remaining.forEach(function (n) {
      var c = cityInfo(n);
      var d = cur ? haversineKm(cur.lat, cur.lng, c.lat, c.lng) : 0;
      if (d < bestD) { bestD = d; best = n; }
    });
    if (cur) totalKm += bestD;
    ordered.push(best);
    cur = cityInfo(best);
    remaining.splice(remaining.indexOf(best), 1);
  }
  return { order: ordered.concat(unknown), totalKm: Math.round(totalKm) };
}
/* 同城两点之间：地铁按 30km/h + 换乘 10 分钟，打车/开车按 35km/h 估算 */
function transitEstimate(lat1, lng1, lat2, lng2) {
  var km = haversineKm(lat1, lng1, lat2, lng2);
  var metro = Math.round(km / 30 * 60 + 10);
  var taxi = Math.round(km / 35 * 60);
  return { km: km, metro: metro, taxi: taxi, text: '约' + km.toFixed(1) + '公里 · 地铁约' + metro + '分钟 / 打车约' + taxi + '分钟（估算）' };
}
/* 城市之间：300 公里内建议高铁（250km/h），300 公里以上建议飞机（800km/h + 2 小时机场耗时） */
function interCityEstimate(a, b) {
  if (!a || !b || !a.lat || !b.lat) return null;
  var km = haversineKm(a.lat, a.lng, b.lat, b.lng);
  if (km <= 300) return { km: km, mode: '高铁', hours: (km / 250).toFixed(1) };
  return { km: km, mode: '飞机', hours: (km / 800 + 2).toFixed(1) };
}

/* ---------- v1.3.4 第二阶段：景点坐标与照片数据（懒加载，打包在 www/data/ 下） ----------
   加载方式：静态 JSON，随 App 打包，首屏不加载；第一次需要坐标/照片时才 fetch，
   内存缓存，全程零 API key。fetch 不可用或失败时静默降级（坐标回退城市库/城市中心，
   照片显示占位图），绝不抛错、绝不阻塞首屏。 */
var spotCoordsData = null;  /* {"景点名": {lat, lng, source, city, ...}}，376 条 */
var spotPhotosData = null;  /* {"景点名": {url, urls, source, credit, ...}}，v1.3.6：高德实拍优先，其次 Wikimedia；source 标注"高德"/"Wikimedia Commons" */
var spotRatingsData = null; /* v1.3.5：{"景点名": {city, poi_id, rating, fetched_date}}，364 条（376 库减 12 条港澳景点；有评分 213 条，无评分 151 条，rating 为 null）；评分来自高德 place/text，核验日期 2026-12-07，App 内只显示评分，不编造评论 */
var spotDataPromise = null;
var spotDataLoaded = false;
function loadSpotData() {
  if (spotDataLoaded) return Promise.resolve({ coords: spotCoordsData, photos: spotPhotosData, ratings: spotRatingsData });
  if (spotDataPromise) return spotDataPromise;
  if (typeof fetch !== 'function') {
    spotCoordsData = {}; spotPhotosData = {}; spotRatingsData = {}; spotDataLoaded = true;
    return Promise.resolve({ coords: {}, photos: {}, ratings: {} });
  }
  spotDataPromise = Promise.all([
    fetch('data/spot-coords.json').then(function (r) { if (!r.ok) throw new Error('coords ' + r.status); return r.json(); }).catch(function () { return {}; }),
    fetch('data/spot-photos.json').then(function (r) { if (!r.ok) throw new Error('photos ' + r.status); return r.json(); }).catch(function () { return {}; }),
    fetch('data/spot-ratings.json').then(function (r) { if (!r.ok) throw new Error('ratings ' + r.status); return r.json(); }).catch(function () { return {}; })
  ]).then(function (parts) {
    spotCoordsData = parts[0] || {}; spotPhotosData = parts[1] || {}; spotRatingsData = parts[2] || {};
    spotDataLoaded = true;
    refreshSpotPhotos(); /* 数据到货后只把占位图原地换成真照片，不重渲染整页（不打断天气芯片/联网查询等异步 UI） */
    refreshSpotRatings(); /* 同理：把评分空位原地填上，不重渲染 */
    return { coords: spotCoordsData, photos: spotPhotosData, ratings: spotRatingsData };
  }).catch(function () {
    spotCoordsData = {}; spotPhotosData = {}; spotRatingsData = {}; spotDataLoaded = true;
    return { coords: {}, photos: {}, ratings: {} };
  });
  return spotDataPromise;
}
/* 数据到货后把已渲染的占位图原地换成真照片（按 data-spotname 查）；无照片的保持占位图 */
function refreshSpotPhotos() {
  try {
    document.querySelectorAll('.spot-thumb.ph[data-spotname]').forEach(function (el) {
      var name = el.getAttribute('data-spotname') || '';
      var city = el.getAttribute('data-spotcity') || '';
      var cat = el.getAttribute('data-spotcat') || '景点';
      if (!name || !spotPhotoLookup(name, city)) return;
      var tmp = document.createElement('div');
      tmp.innerHTML = spotPhotoHtml(name, city, cat, el.classList.contains('lg') ? 'lg' : '');
      var fresh = tmp.firstChild;
      if (fresh && el.parentNode) el.parentNode.replaceChild(fresh, el);
    });
  } catch (e) { /* 占位图刷新失败不影响主流程 */ }
}
/* 触发一次懒加载（首屏不加载）；到货后由 refreshSpotPhotos 原地换图，不重渲染 */
var spotDataRefreshArmed = false;
function ensureSpotData() {
  if (spotDataLoaded || spotDataRefreshArmed) return;
  spotDataRefreshArmed = true;
  loadSpotData().catch(function () { /* 降级：保持占位图/城市库坐标 */ });
}
/* 按名 + 城市查调研坐标：同名景点（世界之窗/金沙滩/烟台山）按城市匹配，城市对不上不用该条。
   source 为 city-center 的是城市中心估算，precise=false，界面上不显示虚假精确位置。 */
function spotCoordLookup(name, city) {
  if (!spotCoordsData) return null;
  var e = spotCoordsData[name];
  if (!e || e.lat == null || e.lng == null) return null;
  if (city && e.city && e.city !== city) return null;
  return { lat: e.lat, lng: e.lng, precise: e.source !== 'city-center', source: e.source || '' };
}
function spotPhotoLookup(name, city) {
  if (!spotPhotosData) return null;
  var e = spotPhotosData[name];
  if (!e || !e.url) return null;
  if (city && e.city && e.city !== city) return null;
  return e;
}
/* v1.3.5：高德评分查询（按名 + 城市，同名景点按城市匹配，城市对不上不用该条）。
   rating 为 null 表示高德未返回评分，界面显示“暂无评分”，绝不写 0 分、不编造。
   liveRating：联网现搜结果自带的实时评分（biz_ext.rating），有则优先显示，标注“实时”。 */
var SPOT_RATING_DATE = '2026-12-07';
function spotRatingLookup(name, city) {
  if (!spotRatingsData) return null;
  var e = spotRatingsData[name];
  if (!e) return null;
  if (city && e.city && e.city !== city) return null;
  return e;
}
function spotRatingHtml(name, city, liveRating) {
  var cls = 'spot-rating', txt = '';
  if (liveRating != null && String(liveRating) !== '') {
    cls += ' has';
    txt = '★ 高德评分 ' + esc(String(liveRating)) + ' 分（实时）';
  } else if (spotDataLoaded) {
    var e = spotRatingLookup(name, city);
    if (e && e.rating != null && String(e.rating) !== '') {
      cls += ' has';
      txt = '★ 高德评分 ' + esc(String(e.rating)) + ' 分（' + SPOT_RATING_DATE + '）';
    } else {
      cls += ' none';
      txt = '暂无评分';
    }
  }
  return '<span class="' + cls + '" data-spotname="' + esc(name) + '" data-spotcity="' + esc(city || '') + '">' + txt + '</span>';
}
/* 评分数据到货后，把已渲染的评分空位原地填上（详情弹层 / 地图卡片 / 景点列表通用），不重渲染整页 */
function refreshSpotRatings() {
  if (!spotDataLoaded) return;
  try {
    document.querySelectorAll('.spot-rating[data-spotname]').forEach(function (el) {
      var tmp = document.createElement('div');
      tmp.innerHTML = spotRatingHtml(el.getAttribute('data-spotname') || '', el.getAttribute('data-spotcity') || '');
      var fresh = tmp.firstChild;
      if (fresh && el.parentNode) el.parentNode.replaceChild(fresh, el);
    });
  } catch (e) { /* 评分刷新失败不影响主流程 */ }
}
/* ---------- v1.3.4：一键规划最优路线（最近邻 + haversine 直线距离，全部为估算） ----------
   坐标来源（按优先级）：调研坐标（nominatim/wikidata/city-db 精确；city-center 为城市中心估算）
   → 行程点自带 lat/lng → 城市库同名景点坐标 → 城市中心坐标（precise=false，
   界面上标注“用城市中心估算”，不在界面上显示虚假精确位置）。 */
function spotCoordFor(stop) {
  var city = stop.city || '';
  var looked = spotCoordLookup(stop.place, city);
  if (looked) return looked;
  if (stop.lat && stop.lng) return { lat: stop.lat, lng: stop.lng, precise: true, source: 'stop' };
  if (city) {
    var info = cityInfo(city);
    if (info && info.spots) {
      for (var i = 0; i < info.spots.length; i++) {
        var sp = info.spots[i];
        if (sp[0] === stop.place && sp[1] && sp[2]) return { lat: sp[1], lng: sp[2], precise: true, source: 'city-db' };
      }
    }
    if (info && info.lat && info.lng) return { lat: info.lat, lng: info.lng, precise: false, source: 'city-center' };
  }
  return null;
}
/* v1.3.6：统一取图链 —— 传入按优先级排好的 URL 列表（高德实拍 → Wikimedia → …），
   首张作 src，其余进 data-fallbacks；加载失败时全局 error 捕获按链换下一张，
   链耗尽才换场景占位图，绝不出现破图。 */
function spotImgTag(urls, name, credit) {
  var list = (urls || []).filter(function (u) { return !!u; });
  if (!list.length) return '';
  var rest = list.slice(1);
  var fb = rest.length ? ' data-fallbacks=\'' + esc(JSON.stringify(rest)) + '\'' : '';
  return '<img class="spot-photo" src="' + esc(list[0]) + '"' + fb + ' alt="' + esc(name) + '" loading="lazy">' +
    (credit ? '<span class="spot-credit">' + credit + '</span>' : '');
}
/* 景点照片 HTML：有真实照片用 <img> + 来源署名；无照片用同类场景占位图（分类 emoji + 渐变底），不留空白。
   取图优先级（v1.3.6 统一）：高德实拍 → Wikimedia → 场景占位图；加载失败时全局 error 捕获（见 bind 末尾）
   按 data-fallbacks 链换下一张，链耗尽才换占位图。评分：卡片只显示照片 + 名称 + 地址/说明 + 距离，绝不编造评分。 */
function spotPhotoHtml(name, city, cat, size) {
  ensureSpotData();
  var ph = spotPhotoLookup(name, city);
  var cls = 'spot-thumb' + (size === 'lg' ? ' lg' : '');
  var wikiUrls = ph ? (ph.urls && ph.urls.length ? ph.urls : [ph.url]).filter(function (u) { return !!u; }) : [];
  /* v1.3.6 联网现取：本会话已取到高德实拍 → 直接用，Wikimedia 图退为后备；
     否则先按原有链渲染（Wikimedia 或占位），后台现取，取到后原地升级（见 requestLiveSpotPhoto） */
  var live = livePhotoCache[livePhotoKey(name, city)];
  if (live && live.urls && live.urls.length) {
    return spotThumbHtml(name, city, cat, size, live.urls.concat(wikiUrls).slice(0, 4), '图：高德实拍', true);
  }
  requestLiveSpotPhoto(name, city);
  if (ph) {
    var urls = wikiUrls;
    var credit;
    if (ph.source === '高德') {
      credit = '图：高德实拍' + (ph.poi_name && ph.poi_name !== name ? '（' + esc(ph.poi_name) + '）' : '');
    } else {
      credit = '图：' + esc(ph.author || '佚名') + ' / Wikimedia Commons' + (ph.note ? '（' + esc(ph.note) + '）' : '');
    }
    return '<div class="' + cls + '" data-spotname="' + esc(name) + '" data-spotcity="' + esc(city || '') + '" data-spotcat="' + esc(cat || '景点') + '">' + spotImgTag(urls, name, credit) + '</div>';
  }
  var emoji = (cat === '美食') ? '🍜' : (cat === '交通') ? '🚄' : (cat === '住宿') ? '🏨' : '🏞️';
  return '<div class="' + cls + ' ph" data-spotname="' + esc(name) + '" data-spotcity="' + esc(city || '') + '" data-spotcat="' + esc(cat || '景点') + '"><span class="spot-ph-emoji">' + emoji + '</span><span class="spot-ph-text">暂无照片</span></div>';
}
/* 高德实拍 thumb：带 data-spotname/city 供原地升级识别，data-live="1" 标记已是实拍、不再重复升级 */
function spotThumbHtml(name, city, cat, size, urls, credit, live) {
  var cls = 'spot-thumb' + (size === 'lg' ? ' lg' : '');
  return '<div class="' + cls + '" data-spotname="' + esc(name) + '" data-spotcity="' + esc(city || '') + '" data-spotcat="' + esc(cat || '景点') + '"' + (live ? ' data-live="1"' : '') + '>' + spotImgTag(urls, name, credit) + '</div>';
}
/* ---------- v1.3.6：景点图片联网现取（用户纠正：别批量拉图，联网现取） ----------
   展示某个景点时按“城市|景点名”调一次 place/text（extensions=all，取 POI photos
   前 2 张高德实拍 store.is.autonavi.com），成功后把当前页上该景点的占位/Wikimedia
   图原地换成高德实拍；无 Key / 无网 / 该 POI 无图 / 超时 / 失败一律静默回落，
   不弹报错、不打断用户。复用现搜同一 Key 与请求链（amapWebKey + place/text，
   restapi.amap.com 返回 Access-Control-Allow-Origin: *，WebView 内可直接调）。
   缓存：同一会话内存 Map（成功结果与“该 POI 无图”都缓存；网络错误不缓存，网络
   恢复后可再试）；并发去重：同一景点同时只发一次请求（inflight Promise 共享）。
   不下载任何图片文件，不把任何 URL 写进数据文件，data/spot-photos.json 保持 90 张作后备。 */
var LIVE_PHOTO_TIMEOUT_MS = 8000; /* 单次现取 8 秒超时，与现搜/天气一致 */
var livePhotoCache = {};    /* "城市|景点名" -> {urls:[...]}；urls 为空表示该 POI 无图（已缓存，不再请求） */
var livePhotoInflight = {}; /* "城市|景点名" -> Promise；同一景点并发只发一次请求 */
function livePhotoKey(name, city) { return (city || '') + '|' + (name || ''); }
/* POI 城市校验（松匹配）：高德 cityname 常带“市”后缀（深圳市/北京市），请求城市多为
   短名（深圳/北京）；去后缀后相等或互含即算同城，避免别城同名 POI 的照片串用 */
function livePhotoCityMatch(poiCity, city) {
  if (!city) return true;
  if (!poiCity) return false;
  if (poiCity === city) return true;
  var c = String(city).replace(/市$/, '');
  var p = String(poiCity).replace(/市$/, '');
  return p === c || p.indexOf(c) !== -1 || c.indexOf(p) !== -1;
}
/* 取某 POI 的高德实拍（前 2 张）：复用现搜的 parseAmapPois 解析（http 统一升 https），
   不限 types（选点页也有美食/打卡点），只取 1 条（offset=1），不重试；无 Key 时
   不发起任何请求；失败返回 null（不缓存）。POI 匹配：先精确同名，再名字互含且有图的，
   避免把别处同名/近似景点的照片安到当前景点上。 */
function fetchLiveSpotPhotos(name, city) {
  var k = livePhotoKey(name, city);
  if (livePhotoCache[k]) return Promise.resolve(livePhotoCache[k]);
  if (livePhotoInflight[k]) return livePhotoInflight[k];
  var key = amapWebKey();
  if (!key) return Promise.resolve(null);
  var params = 'key=' + encodeURIComponent(key) +
    '&keywords=' + encodeURIComponent(name) +
    '&city=' + encodeURIComponent(city || '') +
    '&extensions=all&offset=1&page=1&output=json';
  var p = fetchJsonTimeout(AMAP_PLACE_TEXT_URL + '?' + params, LIVE_PHOTO_TIMEOUT_MS).then(function (j) {
    var res = { urls: [] };
    if (j && j.status === '1') {
      var pois = parseAmapPois(j);
      /* 先按城市过滤（别城同名 POI 直接排除，宁可无图也不串图），再按名匹配 */
      var inCity = pois.filter(function (poi) { return livePhotoCityMatch(poi.city, city); });
      var hit = null;
      inCity.forEach(function (poi) { if (!hit && poi.name === name) hit = poi; });
      if (!hit) inCity.forEach(function (poi) { if (!hit && poi.photos && poi.photos.length && (poi.name.indexOf(name) !== -1 || name.indexOf(poi.name) !== -1)) hit = poi; });
      if (hit && hit.photos) res.urls = hit.photos.slice(0, 2);
    }
    livePhotoCache[k] = res;
    delete livePhotoInflight[k];
    return res;
  }).catch(function () {
    delete livePhotoInflight[k];
    return null; /* 失败静默回落：不缓存、不弹错，当前页保持 Wikimedia/占位图 */
  });
  livePhotoInflight[k] = p;
  return p;
}
/* 展示时触发一次现取（fire-and-forget，不阻塞渲染、不参与列表滚动）：
   取到图就把当前页上该景点的图原地升级；缓存命中且有图时也直接升级
   （例如数据到货后重渲染的卡片）。 */
function requestLiveSpotPhoto(name, city) {
  if (!name) return;
  var k = livePhotoKey(name, city);
  if (livePhotoCache[k]) {
    if (livePhotoCache[k].urls.length) upgradeSpotPhotoDom(name, city, livePhotoCache[k].urls);
    return;
  }
  fetchLiveSpotPhotos(name, city).then(function (res) {
    if (res && res.urls && res.urls.length) upgradeSpotPhotoDom(name, city, res.urls);
  }).catch(function () { /* 静默回落 */ });
}
/* 把页面上所有该景点（按名 + 城市匹配，同名景点城市对不上不动）的占位/Wikimedia 图
   原地换成高德实拍：有 <img> 的把高德图插到链首、原图退为后备（加载失败仍按
   data-fallbacks 链回落到 Wikimedia 再到占位图，绝不破图）；占位图的整块替换；
   已是高德实拍（data-live="1"）的不动。 */
function upgradeSpotPhotoDom(name, city, urls) {
  if (!urls || !urls.length) return;
  try {
    document.querySelectorAll('.spot-thumb[data-spotname]').forEach(function (el) {
      if (el.getAttribute('data-spotname') !== name) return;
      var ec = el.getAttribute('data-spotcity') || '';
      if (city && ec && ec !== city) return;
      if (el.getAttribute('data-live') === '1') return;
      var img = el.querySelector('img.spot-photo');
      if (img) {
        var chain = urls.slice();
        var cur = img.getAttribute('src');
        if (cur && chain.indexOf(cur) === -1) chain.push(cur);
        try {
          var fb = JSON.parse(img.getAttribute('data-fallbacks') || '[]');
          (fb || []).forEach(function (u) { if (u && chain.indexOf(u) === -1) chain.push(u); });
        } catch (e) { /* 旧链解析失败则丢弃，只保留高德图 + 当前图 */ }
        chain = chain.slice(0, 4);
        el.setAttribute('data-live', '1'); /* 标在外层 thumb 上，与跳过检查一致 */
        img.setAttribute('data-fallbacks', JSON.stringify(chain.slice(1)));
        var credit = el.querySelector('.spot-credit');
        if (credit) credit.textContent = '图：高德实拍';
        if (img.getAttribute('src') !== chain[0]) img.src = chain[0];
      } else {
        var tmp = document.createElement('div');
        tmp.innerHTML = spotThumbHtml(name, city, el.getAttribute('data-spotcat') || '景点', el.classList.contains('lg') ? 'lg' : '', urls, '图：高德实拍', true);
        var fresh = tmp.firstChild;
        if (fresh && el.parentNode) el.parentNode.replaceChild(fresh, el);
      }
    });
  } catch (e) { /* 升级失败不影响主流程，保持原图 */ }
}
function planOptimalRoute(stops, origin) {
  /* stops: [{id, place, city, lat, lng}]（调用方已过滤掉交通段）；
     origin: {lat, lng} | null。起点：有 origin 用 origin，否则用当前第一站；
     其余按最近邻贪心重排。返回 {order:[id...], legs:[{fromId,toId,fromName,toName,km}],
     totalKm, usedCityCenter}，每段 km 保留 1 位小数，全部为直线距离估算。 */
  var pts = stops.map(function (s) {
    var c = spotCoordFor(s);
    return { id: s.id, name: s.place, lat: c ? c.lat : null, lng: c ? c.lng : null, precise: c ? c.precise : false };
  }).filter(function (p) { return p.lat != null && p.lng != null; });
  if (pts.length < 2) return null;
  var usedCityCenter = pts.some(function (p) { return !p.precise; });
  var start, rest = pts.slice();
  if (origin && origin.lat && origin.lng) {
    start = { id: null, name: '我的位置', lat: origin.lat, lng: origin.lng };
  } else {
    start = rest.shift();
  }
  var order = [], legs = [], total = 0, cur = start;
  if (start.id) order.push(start.id);
  while (rest.length) {
    var best = null, bestD = Infinity;
    rest.forEach(function (p) {
      var d = haversineKm(cur.lat, cur.lng, p.lat, p.lng);
      if (d < bestD) { bestD = d; best = p; }
    });
    var km = Math.round(bestD * 10) / 10;
    legs.push({ fromId: cur.id, toId: best.id, fromName: cur.name, toName: best.name, km: km });
    total += bestD;
    order.push(best.id);
    cur = best;
    rest.splice(rest.indexOf(best), 1);
  }
  return { order: order, legs: legs, totalKm: Math.round(total * 10) / 10, usedCityCenter: usedCityCenter };
}
function clearDayLegs(trip, dateStr) {
  (trip.stops || []).forEach(function (s) {
    if (s.date === dateStr && !s.seg) { delete s.legKm; }
  });
}
function applyOptimalRoute(trip, dateStr) {
  var dayStops = (trip.stops || []).filter(function (s) { return s.date === dateStr && !s.seg; })
    .sort(function (a, b) { return (a.time || '').localeCompare(b.time || ''); });
  if (dayStops.length < 2) return null;
  /* 出发点：第一天且有定位时从我的位置出发，否则从当前第一站出发 */
  var origin = (trip.originGeo && trip.originGeo.lat && dateStr === dayList(trip)[0])
    ? { lat: trip.originGeo.lat, lng: trip.originGeo.lng } : null;
  var res = planOptimalRoute(dayStops, origin);
  if (!res) return null;
  var byId = {};
  dayStops.forEach(function (s) { byId[s.id] = s; });
  var ordered = res.order.map(function (id) { return byId[id]; }).filter(Boolean);
  dayStops.forEach(function (s) { if (ordered.indexOf(s) === -1) ordered.push(s); }); /* 无坐标的点保持原位追加在末尾 */
  /* 按新顺序重排时间：从当天最早时间起，每站 +2 小时 */
  var firstTime = dayStops[0].time || '09:00';
  var parts = firstTime.split(':');
  var h = parseInt(parts[0], 10) || 9, m = parseInt(parts[1], 10) || 0;
  clearDayLegs(trip, dateStr);
  ordered.forEach(function (s, i) {
    var mins = m + i * 120;
    var hh = h + Math.floor(mins / 60), mm = mins % 60;
    s.time = (hh < 10 ? '0' + hh : '' + hh) + ':' + (mm < 10 ? '0' + mm : '' + mm);
  });
  /* 每站到下一站的直线距离（存到 stop.legKm 上，行程卡片与第二阶段地图共用）与换乘估算 */
  var legByFrom = {};
  res.legs.forEach(function (l) { legByFrom[l.fromId] = l; });
  ordered.forEach(function (s, i) {
    if (i < ordered.length - 1) {
      var leg = legByFrom[s.id];
      if (leg) s.legKm = leg.km;
      var a = spotCoordFor(s), b = spotCoordFor(ordered[i + 1]);
      if (a && b) s.transit = transitEstimate(a.lat, a.lng, b.lat, b.lng).text;
    }
  });
  /* 写回：当天非交通段按新顺序排，交通段保持原位不动 */
  var others = (trip.stops || []).filter(function (s) { return !(s.date === dateStr && !s.seg); });
  trip.stops = others.concat(ordered);
  saveStore();
  return res;
}
/* 手动再调整顺序：与相邻站互换时间（行程按时间排序，换时间即换顺序）；换完清除旧的路段距离 */
function moveStop(trip, stopId, dir) {
  var dayStops = (trip.stops || []).filter(function (s) { return s.date === state.day && !s.seg; })
    .sort(function (a, b) { return (a.time || '').localeCompare(b.time || ''); });
  var idx = -1;
  dayStops.forEach(function (s, i) { if (s.id === stopId) idx = i; });
  var j = idx + dir;
  if (idx < 0 || j < 0 || j >= dayStops.length) return false;
  var tmp = dayStops[idx].time;
  dayStops[idx].time = dayStops[j].time;
  dayStops[j].time = tmp;
  clearDayLegs(trip, state.day);
  saveStore();
  return true;
}
function genericSpots(name) {
  return [
    [name + '地标', 0, 0, '景点', 2, '先去最出名的地标'],
    [name + '老街', 0, 0, '景点', 2, '慢慢逛'],
    [name + '博物馆', 0, 0, '景点', 2, '了解当地历史'],
    ['当地特色美食街', 0, 0, '美食', 1.5, '问问本地人推荐'],
    [name + '夜市', 0, 0, '美食', 2, '夜市觅食']
  ];
}

/* ---------- 数据层 ---------- */
function normalizeTrip(t) {
  if (!t) return t;
  t.stops = t.stops || []; t.expenses = t.expenses || []; t.packing = t.packing || [];
  if (!t.budget || typeof t.budget !== 'object') t.budget = {};
  if (!t.cities || !t.cities.length) {
    /* 兼容老数据：只有 destination 字符串的单城市行程 */
    t.cities = [{ name: t.dest || '未知', days: null }];
  }
  if (t.origin === undefined) t.origin = '';
  return t;
}
function loadStore() {
  try {
    var raw = localStorage.getItem(LS_KEY);
    if (raw) {
      var d = JSON.parse(raw);
      if (d && Array.isArray(d.trips)) {
        d.trips.forEach(normalizeTrip);
        if (!Array.isArray(d.wishlist)) d.wishlist = [];
        return d;
      }
    }
  } catch (e) { /* 忽略损坏数据 */ }
  return { trips: [], wishlist: [] };
}
function saveStore() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(store)); } catch (e) { toast('保存失败：存储空间不足'); }
}
var store = loadStore();
saveStore(); /* 把迁移后的老数据写回 */
function uid() { return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function getTrip(id) {
  var t = store.trips.find(function (x) { return x.id === id; }) || null;
  return t ? normalizeTrip(t) : null;
}

/* ---------- 多城市行程模型 ---------- */
function tripCityList(t) {
  return (t.cities || []).map(function (c) {
    return { name: c.name, days: (c.days && +c.days > 0) ? +c.days : suggestedDays(c.name) };
  });
}
function tripDest(t) { return tripCityList(t).map(function (c) { return c.name; }).join(' → '); }
function tripHasPermit(t) { return tripCityList(t).some(function (c) { return cityNeedsPermit(c.name); }); }
/* 每天属于哪个城市：在本城市第几天、共几天 */
function dayCityMap(t) {
  var days = dayList(t), cities = tripCityList(t), map = {}, idx = 0;
  cities.forEach(function (c, ci) {
    for (var i = 0; i < c.days; i++) {
      if (idx < days.length) {
        map[days[idx]] = { name: c.name, dayInCity: i + 1, cityIndex: ci, cityDays: c.days };
        idx++;
      }
    }
  });
  while (idx < days.length) {
    var last = cities[cities.length - 1] || { name: t.dest || '未知', days: 1 };
    map[days[idx]] = { name: last.name, dayInCity: last.days + (idx - tripCityList(t).reduce(function (s, x) { return s + x.days; }, 0)) + 1, cityIndex: cities.length - 1, cityDays: last.days };
    idx++;
  }
  return map;
}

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
/* v1.3.1 弹层滚动锁定：全局计数，多个弹层叠加时计数归零才解锁背景滚动 */
var sheetLockCount = 0, sheetSavedScrollY = 0;
function lockBodyScroll() {
  if (sheetLockCount === 0) {
    try { sheetSavedScrollY = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0; } catch (e) { sheetSavedScrollY = 0; }
    document.body.classList.add('sheet-locked');
    document.documentElement.classList.add('sheet-locked');
    try { document.body.style.overflow = 'hidden'; document.documentElement.style.overflow = 'hidden'; } catch (e) {}
  }
  sheetLockCount++;
}
function unlockBodyScroll() {
  sheetLockCount = Math.max(0, sheetLockCount - 1);
  if (sheetLockCount === 0) {
    document.body.classList.remove('sheet-locked');
    document.documentElement.classList.remove('sheet-locked');
    try { document.body.style.overflow = ''; document.documentElement.style.overflow = ''; } catch (e) {}
    try { window.scrollTo(0, sheetSavedScrollY); document.body.scrollTop = sheetSavedScrollY; document.documentElement.scrollTop = sheetSavedScrollY; } catch (e) {}
  }
}
/* ---------- v1.3.4：页面切换动画状态机 ----------
   原则：状态切换保持同步，动画只是视觉层，永远不与返回键状态机打架。
   - 页面：showView 同步切页，进场页按方向播进入动画（前进从右滑入 / 返回从左滑入）；
     所谓“出场”就是进场页的反向滑动，不存在“动画中途页面已切走”的竞态。
   - 弹层：openSheet 播底部滑入；closeSheet 同步出栈并解锁滚动（返回键立即可以继续响应），
     视觉上再用 220ms 滑出；滑出期间（closingSheets 非空）handleBackButton 忽略新的返回，
     防止一次返回被重复消费。ANIM_MS<=0 时关闭同步完成（冒烟测试用）。 */
var ANIM_MS = 240;
var closingSheets = {}; /* id -> timeout，正在滑出的弹层 */
var openSheetStack = [];
function openSheet(id) {
  var el = $(id); if (!el) return;
  if (closingSheets[id]) {
    /* 滑出中途重新打开：取消关闭计时，重新入栈并重新锁定滚动（closeSheet 已同步出栈/解锁） */
    clearTimeout(closingSheets[id]); delete closingSheets[id];
    el.classList.remove('closing');
    openSheetStack.push(id); lockBodyScroll();
    return;
  }
  if (!el.classList.contains('open')) { el.classList.add('open'); openSheetStack.push(id); lockBodyScroll(); }
}
function closeSheet(id) {
  var el = $(id); if (!el) return;
  if (!el.classList.contains('open') || closingSheets[id]) return;
  var i = openSheetStack.lastIndexOf(id);
  if (i > -1) openSheetStack.splice(i, 1);
  unlockBodyScroll();
  if (ANIM_MS <= 0) { el.classList.remove('open'); return; }
  el.classList.add('closing');
  closingSheets[id] = setTimeout(function () {
    delete closingSheets[id];
    el.classList.remove('closing');
    el.classList.remove('open');
  }, 220);
}
document.querySelectorAll('.sheet').forEach(function (sh) {
  sh.addEventListener('click', function (e) { if (e.target === sh) closeSheet(sh.id); });
  /* 遮罩上的 touchmove 不冒泡到背景，防止弹层滚动穿透 */
  sh.addEventListener('touchmove', function (e) {
    if (e.target === sh) { try { e.preventDefault(); } catch (err) {} }
  }, { passive: false });
});
/* ---------- v1.3.2：系统返回键（Android backButton）返回栈 ---------- */
/* 状态机（优先级从高到低）：
   1. 弹层栈非空 → 关最顶层弹层（openSheetStack 栈顶，见上；底层页面不动）；
   2. 页面返回栈非空 → 回上一级页面（backStack 栈顶；逐级回，不跳级）；
   3. 根级页面（首页 / 想去清单）→ 第一次按只 toast“再按一次退出”，
      2 秒内再按才调 App.exitApp() 退出；超时后重新计时。
   页面栈由 showView 统一维护（见下）：进二级/三级页时把当前页入栈，
   回到根级页时清空栈；带 fromBack 的回退不重复入栈。导航栏切换属于
   平级切换，同样回到根级并清空栈。tab 切换（行程/记账/行李/工具）
   不是页面，不进栈。
   注册方式：Capacitor 原生层一旦有 backButton 监听器，就会把返回键
   交给 JS，不再默认退出（见 @capacitor/app AppPlugin）。Web 端 /
   插件缺失时静默不注册，不影响浏览器调试。jsdom 测试用
   window.__capAppMock 注入桩（见 tests/smoke.js）。 */
var backStack = [];                 /* [{view, tripId, tab}]，栈顶 = 上一级页面 */
var currentViewId = 'view-trips';   /* 与 showView 同步 */
var currentTripId = null;           /* 当前详情页的行程 id（非详情页为 null） */
var lastBackPressAt = 0;            /* 首页双击退出的第一次按下时间 */
var BACK_EXIT_WINDOW_MS = 2000;
var ROOT_VIEWS = { 'view-trips': true, 'view-wishlist': true };
function getCapApp() {
  if (typeof window !== 'undefined' && window.__capAppMock) return window.__capAppMock;
  var C = (typeof window !== 'undefined') ? window.Capacitor : null;
  return (C && C.Plugins && C.Plugins.App) || null;
}
function handleBackButton() {
  /* 弹层正在滑出动画中：忽略这次返回，等动画结束（状态已同步出栈，不会重复关） */
  if (Object.keys(closingSheets).length) return;
  /* 1. 先关最顶层弹层（底层页面不退出，滚动锁定由 closeSheet 恢复） */
  var top = openSheetStack.length ? openSheetStack[openSheetStack.length - 1] : null;
  if (top) { closeSheet(top); return; }
  /* 2. 地图视图内：全屏先退全屏，否则先回列表视图（不直接退详情页） */
  if (currentViewId === 'view-detail' && state.tab === 'plan' && state.planView === 'map') {
    var mw = $('map-wrap');
    if (mw && mw.classList.contains('map-fullscreen')) {
      mw.classList.remove('map-fullscreen');
      setTimeout(function () { try { if (mapObj) mapObj.map.invalidateSize(); } catch (e) {} }, 60);
      return;
    }
    setPlanView('list');
    return;
  }
  /* 3. 按页面层级回上一级 */
  var prev = backStack.pop();
  if (prev) { goBackTo(prev); return; }
  /* 4. 根级页面：双击退出 */
  var now = Date.now();
  if (now - lastBackPressAt < BACK_EXIT_WINDOW_MS) { exitApp(); return; }
  lastBackPressAt = now;
  toast('再按一次退出');
}
function goBackTo(entry) {
  if (entry.view === 'view-create') {
    showView('view-create', { fromBack: true });
    renderCreateFlow();
  } else if (entry.view === 'view-pick') {
    showView('view-pick', { fromBack: true });
    renderPickPage();
  } else if (entry.view === 'view-preview') {
    showView('view-preview', { fromBack: true });
    renderPreviewPage();
  } else if (entry.view === 'view-detail' && entry.tripId && getTrip(entry.tripId)) {
    state.tripId = entry.tripId;
    if (entry.tab) state.tab = entry.tab;
    showView('view-detail', { fromBack: true });
    renderDetail();
  } else if (entry.view === 'view-planner') {
    showView('view-planner', { fromBack: true });
    renderPlanner();
  } else if (entry.view === 'view-wishlist') {
    showView('view-wishlist', { fromBack: true });
    renderWishlist();
  } else {
    state.tripId = null;
    showView('view-trips', { fromBack: true });
    renderTrips();
  }
}
function exitApp() {
  try {
    var A = getCapApp();
    if (A && A.exitApp) { var p = A.exitApp(); if (p && p.catch) p.catch(function () {}); }
  } catch (e) { /* Web 端无退出接口：什么也不做 */ }
}
function initBackButton() {
  try {
    var A = getCapApp();
    if (!A || !A.addListener) return;
    var p = A.addListener('backButton', handleBackButton);
    if (p && p.catch) p.catch(function () {});
  } catch (e) { /* 插件不可用时不接管返回键 */ }
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

/* ---------- 状态 ---------- */
var state = { tripId: null, tab: 'plan', day: null, editStopId: null, orderParsed: [], noteParsed: [], planView: 'list', mapDay: 'all', lastRoutePlan: null, lastSpotDetail: null, lastAmapPoi: null };

/* ---------- 旅行列表 ---------- */
function renderTrips() {
  var list = $('trip-list');
  $('trip-empty').style.display = store.trips.length ? 'none' : 'block';
  list.innerHTML = store.trips.map(function (t) {
    var days = dayList(t);
    var stops = (t.stops || []).length;
    var total = (t.expenses || []).reduce(function (s, e) { return s + (+e.amount || 0); }, 0);
    var emoji = COVER_EMOJI[t.cover % COVER_EMOJI.length];
    var cities = tripCityList(t);
    var permitTag = tripHasPermit(t) ? ' <span class="permit-tag">🛂 需港澳通行证</span>' : '';
    var genTag = tripCityList(t).some(function (c) { return cityIsGeneric(c.name); }) ? ' <span class="tag generic-tag">通用推荐</span>' : '';
    return '<div class="trip-card" data-id="' + t.id + '">' +
      '<div class="trip-cover" style="background:' + esc(t.color) + '">' + emoji + '</div>' +
      '<div class="trip-info"><h3>' + esc(tripDisplayName(t)) + '</h3>' +
      '<p>' + esc(t.start) + ' → ' + esc(t.end) + ' · ' + days.length + '天 · ' + t.people + '人' +
      (cities.length > 1 ? ' · ' + cities.length + '个城市' : '') + permitTag + genTag + '</p>' +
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
      if (t && confirm('确定删除「' + tripDest(t) + '」这趟旅行吗？行程、记账和行李都会一起删除。')) {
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

/* ---------- 新建旅行：多城市编辑器 ---------- */
var formCities = [{ name: '', days: '' }];
function renderCityRows() {
  var box = $('f-city-list');
  box.innerHTML = formCities.map(function (c, i) {
    var sug = c.name && cityInfo(c.name) ? '建议' + cityInfo(c.name).days + '天' : '';
    return '<div class="city-row">' +
      '<input class="city-name" data-i="' + i + '" list="city-datalist" placeholder="城市，如 北京" maxlength="20" value="' + esc(c.name) + '">' +
      '<input class="city-days" data-i="' + i + '" type="number" min="1" max="30" inputmode="numeric" placeholder="天数' + (sug ? '（' + sug + '）' : '') + '" value="' + esc(c.days) + '">' +
      '<button class="mini-btn city-del" data-i="' + i + '" title="删除该城市" type="button">✕</button></div>';
  }).join('');
  box.querySelectorAll('.city-name').forEach(function (inp) {
    inp.addEventListener('change', function () {
      formCities[+inp.getAttribute('data-i')].name = inp.value.trim();
      renderCityRows(); updateTripDates(); renderPermitHint();
    });
  });
  box.querySelectorAll('.city-days').forEach(function (inp) {
    inp.addEventListener('change', function () {
      formCities[+inp.getAttribute('data-i')].days = inp.value.trim();
      updateTripDates();
    });
  });
  box.querySelectorAll('.city-del').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (formCities.length <= 1) { toast('至少保留一个城市'); return; }
      formCities.splice(+btn.getAttribute('data-i'), 1);
      renderCityRows(); updateTripDates(); renderPermitHint();
    });
  });
}
function formTotalDays() {
  return formCities.reduce(function (s, c) {
    return s + ((c.days && +c.days > 0) ? +c.days : suggestedDays(c.name));
  }, 0);
}
function updateTripDates() {
  var start = $('f-start').value; if (!start) return;
  var total = formTotalDays();
  if (total > 0) {
    var d = parseDate(start);
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + total - 1);
    $('f-end').value = fmtDate(d);
  }
  renderNewTripCalendar();
}
/* v1.3.4：新建旅行弹层的带天气日历（第一城 + 出发日期起的总天数） */
function renderNewTripCalendar() {
  var box = $('f-cal'); if (!box) return;
  var first = formCities.filter(function (c) { return c.name; })[0];
  var start = $('f-start').value;
  if (!first || !start || formTotalDays() <= 0) { box.innerHTML = ''; return; }
  renderWxCalendar('f-cal', {
    city: first.name, start: start, days: formTotalDays(),
    onPick: function (ds) { $('f-start').value = ds; updateTripDates(); }
  });
}
function renderPermitHint() {
  var has = formCities.some(function (c) { return cityNeedsPermit(c.name); });
  $('f-permit-hint').style.display = has ? 'block' : 'none';
}
function smartSortForm() {
  var names = formCities.map(function (c) { return c.name; }).filter(Boolean);
  if (names.length < 2) { toast('至少填两个城市才能排序'); return; }
  var origin = ($('f-origin').value || '').trim();
  var res = smartSortCities(names, origin);
  var byName = {};
  formCities.forEach(function (c) { byName[c.name] = c; });
  formCities = res.order.map(function (n) { return byName[n] || { name: n, days: '' }; });
  renderCityRows();
  $('sort-result').textContent = '建议顺序：' + res.order.join(' → ') + '，全程直线距离约 ' + res.totalKm + ' 公里（估算）';
  $('sort-result').style.display = 'block';
  toast('已按距离排好顺序');
}
function openNewTrip() {
  var today = fmtDate(new Date());
  var tmr = new Date(); tmr.setDate(tmr.getDate() + 2);
  $('f-origin').value = '';
  formCities = [{ name: '', days: '' }];
  renderCityRows();
  $('sort-result').style.display = 'none';
  $('f-permit-hint').style.display = 'none';
  $('f-start').value = today; $('f-end').value = fmtDate(tmr);
  $('f-people').value = 2; pickedColor = COVER_COLORS[0]; renderSwatches();
  renderNewTripCalendar();
  openSheet('sheet-trip');
}
function saveTrip() {
  var cities = formCities.filter(function (c) { return c.name; })
    .map(function (c) { return { name: c.name, days: (c.days && +c.days > 0) ? +c.days : null }; });
  var start = $('f-start').value, end = $('f-end').value;
  var people = Math.max(1, parseInt($('f-people').value, 10) || 1);
  if (!cities.length) { toast('请至少添加一个城市'); return; }
  if (!start || !end) { toast('请选择出发和返回日期'); return; }
  if (end < start) { toast('返回日期不能早于出发日期'); return; }
  var dest = cities.map(function (c) { return c.name; }).join(' → ');
  var trip = {
    id: uid(), dest: dest, cities: cities, origin: ($('f-origin').value || '').trim(),
    start: start, end: end, people: people,
    color: pickedColor, cover: Math.floor(Math.random() * COVER_EMOJI.length),
    stops: [], expenses: [], packing: []
  };
  store.trips.unshift(trip);
  saveStore(); closeSheet('sheet-trip'); renderTrips();
  toast('旅行已创建');
  openTrip(trip.id);
}

/* ---------- 多城市规划页（独立视图） ---------- */
var planner = null;
function resetPlanner() {
  planner = {
    origin: '', start: fmtDate(new Date()), people: 2,
    cities: [],          /* [{name, days}]，days 为 null 表示用建议天数 */
    picked: {},          /* 城市名 -> 已选景点名数组（null = 默认全选） */
    pickedFood: {},      /* 城市名 -> 已选美食/打卡名数组 */
    recTab: {},          /* 城市名 -> 当前推荐 Tab */
    guideOpen: {},       /* 城市名 -> 攻略是否展开 */
    sorted: null,
    myLocation: null  /* v1.3.1：{lat, lng, city, label}，只在本地使用 */
  };
}
function plannerCityList() {
  return planner.cities.map(function (c) {
    return { name: c.name, days: (c.days && +c.days > 0) ? +c.days : suggestedDays(c.name) };
  });
}
function plannerTotalDays() {
  return plannerCityList().reduce(function (s, c) { return s + c.days; }, 0);
}
function plannerEndDate() {
  var total = plannerTotalDays();
  if (!planner.start || total <= 0) return '';
  var d = parseDate(planner.start);
  return fmtDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + total - 1));
}
function openPlanner() {
  resetPlanner();
  $('pl-origin').value = '';
  $('pl-start').value = planner.start;
  $('pl-people').value = 2;
  $('pl-city-search').value = '';
  $('pl-sort-result').style.display = 'none';
  $('pl-permit').style.display = 'none';
  showView('view-planner');
  renderPlanner();
}
function renderPlanner() {
  if (!planner) return;
  renderSpotSearchScope(); /* v1.3.5：联网搜景点范围下拉（全国 + 已选城市） */
  /* 顶部汇总 + 路线时间轴 */
  $('pl-total').value = plannerTotalDays() ? plannerTotalDays() + '天 ' + planner.start.slice(5) + '→' + plannerEndDate().slice(5) : '0天';
  var tl = $('pl-timeline');
  if (tl) {
    tl.innerHTML = plannerOriginBannerHtml() + plannerTimelineHtml();
    tl.querySelectorAll('[data-tl]').forEach(function (b) {
      b.addEventListener('click', function () {
        var cards = document.querySelectorAll('#pl-city-cards .plan-city');
        var card = cards[+b.getAttribute('data-tl')];
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }
  /* v1.3.2：规划页目的地天气（第一城 + 出发日期，复用同一条多源回退链；有缓存时直接画，不重复请求） */
  var pw = $('pl-weather');
  if (pw) {
    if (planner.cities.length && planner.start) {
      pw.style.display = '';
      loadDayWeather(null, planner.start, planner.cities[0].name, 'pl-weather');
    } else { pw.style.display = 'none'; pw.innerHTML = ''; }
  }
  /* v1.3.4：带天气的日历（第一城 + 出发日期起的总天数） */
  var calBox = $('pl-cal');
  if (calBox) {
    if (planner.cities.length && planner.start && plannerTotalDays() > 0) {
      renderWxCalendar('pl-cal', {
        city: planner.cities[0].name, start: planner.start, days: plannerTotalDays(),
        onPick: function (ds) { planner.start = ds; var inp = $('pl-start'); if (inp) inp.value = ds; renderPlanner(); }
      });
    } else calBox.innerHTML = '';
  }
  /* 城市搜索：汉字 / 拼音 / 拼音首字母 / 模糊匹配；无输入时显示热门城市 */
  var q = ($('pl-city-search').value || '').trim();
  var results = searchCities(q, 24);
  var chipsHtml = '';
  if (!q) {
    chipsHtml = '<p class="hint" style="margin:0 0 6px">热门城市（也可直接在上方搜索框输入城市、拼音或首字母，如 北京 / beijing / bj / 乌镇）：</p>';
  } else if (results.length) {
    chipsHtml = '<p class="hint" style="margin:0 0 6px">找到 ' + results.length + ' 个相关地点：</p>';
  }
  chipsHtml += results.map(function (r) {
    var added = planner.cities.some(function (c) { return c.name === r.name; });
    var sub = r.level === 'county' ? ' · ' + esc(r.parent) + ' · 县城' : '';
    return '<button class="chip' + (added ? ' on' : '') + '" data-chip="' + esc(r.name) + '" type="button">' + (added ? '✓ ' : '＋ ') + esc(r.name) + sub + '</button>';
  }).join('');
  if (q && !planner.cities.some(function (c) { return c.name === q; })) {
    chipsHtml += '<button class="chip chip-add" data-chip="' + esc(q) + '" type="button">＋ 直接添加「' + esc(q) + '」（通用推荐）</button>';
  }
  if (!results.length && q) chipsHtml = '<p class="hint">库里没有完全匹配的地点，点下面直接添加，将按通用模板生成可用行程。</p>' + chipsHtml;
  $('pl-city-chips').innerHTML = chipsHtml;
  $('pl-city-chips').querySelectorAll('[data-chip]').forEach(function (b) {
    b.addEventListener('click', function () { togglePlannerCity(b.getAttribute('data-chip')); });
  });
  /* 城市卡片：天数步进 + 立刻显示推荐地点 */
  var box = $('pl-city-cards');
  if (!planner.cities.length) {
    box.innerHTML = '<div class="empty" style="padding:24px 12px"><span class="big">🏙️</span>还没选城市<br>点上面的城市加入行程（建议 3~4 个）</div>';
  } else {
    box.innerHTML = planner.cities.map(function (c, i) {
      var info = cityInfo(c.name);
      var days = (c.days && +c.days > 0) ? +c.days : suggestedDays(c.name);
      var extra = cityExtra(c.name);
      var color = (extra && extra.theme) || '#0d9488';
      var genTag = cityIsGeneric(c.name) ? ' <span class="tag generic-tag">通用推荐</span>' : '';
      var parentTag = (info && info.parent) ? ' · 所属' + esc(info.parent) : '';
      var tab = plannerRecTab(c.name);
      var tabsHtml = '<div class="rec-tabs">' +
        [['sight', '🏞️ 景点'], ['food', '🍜 美食'], ['checkin', '📸 打卡']].map(function (t) {
          return '<button class="rec-tab' + (tab === t[0] ? ' on' : '') + '" data-rectab="' + esc(c.name) + '|' + t[0] + '" type="button">' + t[1] + '</button>';
        }).join('') + '</div>';
      var guideOpen = planner.guideOpen && planner.guideOpen[c.name];
      return '<div class="plan-city" style="--city-color:' + color + '">' +
        '<div class="pc-head"><div class="pc-name"><b>' + esc(c.name) + '</b>' + genTag + '<span>建议 ' + suggestedDays(c.name) + ' 天' + (cityNeedsPermit(c.name) ? ' · 🛂 需港澳通行证' : '') + parentTag + '</span></div>' +
        '<div class="stepper"><button data-dec="' + i + '" type="button">−</button><span>' + days + ' 天</span><button data-inc="' + i + '" type="button">＋</button></div>' +
        '<button class="mini-btn pc-del" data-del="' + i + '" type="button" title="移除该城市">✕</button></div>' +
        '<div class="pc-guide-toggle"><button class="mini-link" data-guide="' + esc(c.name) + '" type="button">' + (guideOpen ? '▾ 收起城市攻略' : '▸ 城市攻略：打卡 / 美食 / 住宿 / 交通 / 逐日') + '</button> <button class="mini-link" data-spotsearch="' + esc(c.name) + '" type="button">🔍 联网搜景点</button></div>' +
        (guideOpen ? '<div class="pc-guide">' + cityGuideHtml(c.name) + '</div>' : '') +
        tabsHtml +
        '<div class="pc-spots">' + plannerRecBody(c.name) + '</div></div>';
    }).join('');
    box.querySelectorAll('[data-dec]').forEach(function (b) {
      b.addEventListener('click', function () {
        var c = planner.cities[+b.getAttribute('data-dec')];
        var d = (c.days && +c.days > 0) ? +c.days : suggestedDays(c.name);
        c.days = Math.max(1, d - 1); planner.sorted = null; renderPlanner();
      });
    });
    box.querySelectorAll('[data-inc]').forEach(function (b) {
      b.addEventListener('click', function () {
        var c = planner.cities[+b.getAttribute('data-inc')];
        var d = (c.days && +c.days > 0) ? +c.days : suggestedDays(c.name);
        c.days = Math.min(30, d + 1); planner.sorted = null; renderPlanner();
      });
    });
    box.querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        planner.cities.splice(+b.getAttribute('data-del'), 1);
        planner.sorted = null; renderPlanner();
      });
    });
    box.querySelectorAll('.spot-toggle').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.getAttribute('data-food')) {
          var parts = b.getAttribute('data-food').split('|');
          togglePlannerFood(parts[0], parts.slice(1).join('|'));
        } else {
          togglePlannerSpot(b.getAttribute('data-city'), b.getAttribute('data-spot'));
        }
      });
    });
    box.querySelectorAll('[data-rectab]').forEach(function (b) {
      b.addEventListener('click', function () {
        var parts = b.getAttribute('data-rectab').split('|');
        plannerSetRecTab(parts[0], parts[1]);
      });
    });
    box.querySelectorAll('[data-guide]').forEach(function (b) {
      b.addEventListener('click', function () {
        var name = b.getAttribute('data-guide');
        planner.guideOpen = planner.guideOpen || {};
        planner.guideOpen[name] = !planner.guideOpen[name];
        renderPlanner();
      });
    });
    box.querySelectorAll('[data-spotsearch]').forEach(function (b) {
      b.addEventListener('click', function () { focusSpotSearch(b.getAttribute('data-spotsearch')); });
    });
    box.querySelectorAll('[data-spotdetail]').forEach(function (b) {
      b.addEventListener('click', function () {
        var parts = b.getAttribute('data-spotdetail').split('|');
        openSpotDetail(parts[0], parts.slice(1).join('|'));
      });
    });
    box.querySelectorAll('[data-wish]').forEach(function (b) {
      b.addEventListener('click', function () {
        var parts = b.getAttribute('data-wish').split('|');
        toggleWishlist(parts[0], parts.slice(1).join('|'));
        renderPlanner();
      });
    });
  }
  /* 证件提醒 */
  $('pl-permit').style.display = planner.cities.some(function (c) { return cityNeedsPermit(c.name); }) ? 'block' : 'none';
}
function togglePlannerCity(name) {
  var i = planner.cities.findIndex(function (c) { return c.name === name; });
  if (i > -1) { planner.cities.splice(i, 1); delete planner.picked[name]; }
  else {
    planner.cities.push({ name: name, days: null });
    planner.picked[name] = null; /* 默认全选 */
  }
  planner.sorted = null; renderPlanner();
}
function togglePlannerSpot(city, spot) {
  var info = cityInfo(city);
  var all = (info ? info.spots : genericSpots(city)).map(function (sp) { return sp[0]; });
  var picked = planner.picked[city];
  if (!picked) picked = all.slice();
  var i = picked.indexOf(spot);
  if (i > -1) picked.splice(i, 1); else picked.push(spot);
  planner.picked[city] = picked;
  renderPlanner();
}
function plannerSort() {
  var names = planner.cities.map(function (c) { return c.name; });
  if (names.length < 2) { toast('至少选两个城市才能排序'); return; }
  var res = smartSortCities(names, (planner.origin || '').trim());
  var byName = {};
  planner.cities.forEach(function (c) { byName[c.name] = c; });
  planner.cities = res.order.map(function (n) { return byName[n] || { name: n, days: null }; });
  planner.sorted = res;
  renderPlanner();
  var originTxt = plannerOriginText();
  $('pl-sort-result').textContent = '建议顺序：' + res.order.join(' → ') + '，全程直线距离约 ' + res.totalKm + ' 公里（估算）' +
    (originTxt ? '；' + originTxt : '');
  $('pl-sort-result').style.display = 'block';
  toast('已按距离排好顺序');
}
function plannerGenerate() {
  if (!planner.cities.length) { toast('请先选至少一个城市'); return; }
  if (!planner.start) { toast('请选择出发日期'); return; }
  var cities = plannerCityList().map(function (c) { return { name: c.name, days: c.days }; });
  var spotPick = {};
  Object.keys(planner.picked).forEach(function (city) {
    if (planner.picked[city]) spotPick[city] = planner.picked[city];
  });
  var trip = {
    id: uid(), dest: cities.map(function (c) { return c.name; }).join(' → '),
    cities: cities, origin: (planner.origin || '').trim(),
    originGeo: planner.myLocation || null, originText: plannerOriginText(),
    start: planner.start, end: plannerEndDate(),
    people: Math.max(1, parseInt(planner.people, 10) || 1),
    color: COVER_COLORS[Math.floor(Math.random() * COVER_COLORS.length)],
    cover: Math.floor(Math.random() * COVER_EMOJI.length),
    stops: [], expenses: [], packing: [], spotPick: spotPick
  };
  store.trips.unshift(trip);
  saveStore();
  state.tripId = trip.id; state.day = dayList(trip)[0];
  aiGenerate({ pace: $('pl-pace').value, pref: $('pl-pref').value });
  /* 规划页挑中的美食 / 打卡：追加到对应城市的第一 / 第二天（午餐、晚餐时段） */
  var foodPick = planner.pickedFood || {};
  var foodCities = Object.keys(foodPick).filter(function (k) { return foodPick[k].length; });
  if (foodCities.length) {
    var t2 = getTrip(trip.id);
    var days2 = dayList(t2), cmap = dayCityMap(t2);
    var dayOfCity = {};
    Object.keys(cmap).forEach(function (d) { if (!dayOfCity[cmap[d].name]) dayOfCity[cmap[d].name] = d; });
    foodCities.forEach(function (city) {
      var d0 = dayOfCity[city] || days2[0];
      foodPick[city].forEach(function (nm, idx) {
        var extra2 = cityExtra(city);
        var isFood = extra2 && extra2.foods.some(function (f) { return f[0] === nm; });
        t2.stops.push({ id: uid(), date: d0, time: idx % 2 === 0 ? '12:00' : '18:30', place: nm, cat: isFood ? '美食' : '景点', no: '', note: isFood ? '规划页挑中的美食' : '规划页挑中的打卡点', city: city });
      });
    });
    saveStore();
    state.day = days2[0]; state.tab = 'plan';
    renderDetail();
  }
}

/* ---------- 旅行详情 ---------- */
function openTrip(id) {
  var t = getTrip(id); if (!t) return;
  state.tripId = id; state.tab = 'plan';
  state.planView = 'list'; state.mapDay = 'all'; state.lastRoutePlan = null;
  if (mapObj) mapObj.key = ''; /* 换行程后地图标记要重建 */
  state.day = dayList(t)[0];
  showView('view-detail');
  renderDetail();
}
/* v1.3.2：维护返回栈。opts.fromBack 为回退调用（不重复入栈）。
   进二级/三级页时把当前页（含行程 id 与页签）入栈；回到根级页清空栈；
   任何页面切换都重置双击退出的计时窗口。 */
function showView(id, opts) {
  opts = opts || {};
  if (!opts.fromBack) {
    if (ROOT_VIEWS[id]) { backStack.length = 0; }
    else if (id !== currentViewId || (id === 'view-detail' && state.tripId !== currentTripId)) {
      backStack.push({ view: currentViewId, tripId: currentTripId, tab: state.tab });
    }
  }
  currentViewId = id;
  currentTripId = (id === 'view-detail') ? state.tripId : null;
  lastBackPressAt = 0;
  document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
  $(id).classList.add('active');
  /* v1.3.4 动画：前进从右滑入，返回从左滑入（200–300ms）。状态已同步切换，
     动画类只影响视觉，ANIM_MS 后摘掉，保证重复切换时动画能重新触发。 */
  var animCls = opts.fromBack ? 'anim-in-back' : 'anim-in-forward';
  var viewEl = $(id);
  viewEl.classList.remove('anim-in-forward', 'anim-in-back');
  try { void viewEl.offsetWidth; } catch (e) { /* jsdom 下 offsetWidth 为 0，无影响 */ }
  viewEl.classList.add(animCls);
  (function (el, cls) {
    setTimeout(function () { el.classList.remove(cls); }, Math.max(0, ANIM_MS) + 30);
  })(viewEl, animCls);
  $('nav-trips').classList.toggle('on', id === 'view-trips');
  $('nav-planner').classList.toggle('on', id === 'view-planner');
  $('nav-wish').classList.toggle('on', id === 'view-wishlist');
  $('nav-new').classList.toggle('on', id === 'view-detail' || id === 'view-create' || id === 'view-pick' || id === 'view-preview');
  /* 本 App 的滚动容器是 body（html/body 高度 100% + overflow-x hidden），
     只调 window.scrollTo 在部分机型上不生效，三处都复位才稳 */
  window.scrollTo(0, 0);
  document.body.scrollTop = 0;
  document.documentElement.scrollTop = 0;
}
var PERMIT_TEXT = '行程包含香港 / 澳门，内地居民需持有效《往来港澳通行证》及有效签注，身份证不能代替。请提前在户口所在地出入境管理部门办理，并确认签注在有效期内。';
function renderDetail() {
  var t = getTrip(state.tripId); if (!t) { showView('view-trips'); return; }
  var days = dayList(t);
  if (!state.day || days.indexOf(state.day) === -1) state.day = days[0];
  var total = (t.expenses || []).reduce(function (s, e) { return s + (+e.amount || 0); }, 0);
  var stops = (t.stops || []).length;
  var done = (t.packing || []).filter(function (p) { return p.done; }).length;
  var cities = tripCityList(t);
  var permitHtml = tripHasPermit(t)
    ? '<div class="permit-banner">🛂 <b>证件提醒</b>：' + PERMIT_TEXT + '</div>' : '';
  var genHtml = tripCityList(t).some(function (c) { return cityIsGeneric(c.name); })
    ? '<div class="generic-banner">💡 <b>通用推荐</b>：行程里有暂无手写攻略的城市（县城 / 未收录地名），已按通用模板生成可用行程和推荐，出发前建议再查一下当地最新信息。</div>' : '';
  $('trip-head').innerHTML =
    '<h2>' + esc(tripDisplayName(t)) + '</h2>' +
    '<p>' + (t.name && t.name !== tripDest(t) ? esc(tripDest(t)) + ' · ' : '') + esc(t.start) + ' → ' + esc(t.end) + ' · ' + days.length + '天 · ' + t.people + '人' +
    (cities.length > 1 ? ' · ' + cities.length + '个城市' : '') +
    (t.origin ? ' · 从' + esc(t.origin) + '出发' : '') + '</p>' +
    (t.originText ? '<p>📍 ' + esc(t.originText) + '</p>' : '') +
    '<div style="margin-top:12px"><button class="btn ghost small" id="btn-share-trip" type="button">📤 分享行程海报</button></div>' +
    permitHtml + genHtml +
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
  var shareBtn = $('btn-share-trip');
  if (shareBtn) shareBtn.addEventListener('click', shareTripPoster);
  if (state.tab === 'plan') renderPlan(t, days);
  if (state.tab === 'expense') renderExpense(t);
  if (state.tab === 'packing') renderPacking(t);
  if (state.tab === 'tools') renderTools(t, days);
}
function switchTab(tab) { state.tab = tab; renderDetail(); }

/* ---------- v1.3.4 第二阶段：地图路线视图（Leaflet 本地引入 + 高德主源 + OSM 备源 + Canvas 示意回退） ---------- */
var TILE_URLS = {
  amap: 'https://webrd01.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
  osm: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
};
var TILE_ATTR = { amap: '© 高德地图', osm: '© OpenStreetMap contributors' };
/* 注意：高德该直链为非官方用法，随时可能调整——URL 集中在此配置，出问题只改这里；
   主源连续失败自动切 OSM 备源，两源都失败回退 Canvas 示意路线图，功能始终可用。
   评分：本次不上（无合规免 key 评分源，见 RESEARCH-v1.3.4.md 任务 5），卡片只显示
   照片 + 名称 + 时间 + 距离，绝不编造评分、绝不照抄 Gooh 录屏里的数字。 */
var MAP_DAY_COLORS = ['#2563eb', '#ec4899', '#22a565', '#f59e0b', '#8b5cf6', '#ef4444', '#0891b2'];
var mapObj = null;        /* {L, map, tileLayer, tileMode, markers: [], polylines: [], key} */
var mapTileWatchdog = null;
var mapShowLines = true;
var leafletPromise = null;

/* Gooh 式距离文案：不足 1km 显示米（如 918m），否则保留 2 位小数 km（如 30.75km） */
function fmtLegKm(km) {
  if (km == null || isNaN(km)) return '';
  if (km < 1) return Math.max(1, Math.round(km * 1000)) + 'm';
  return km.toFixed(2) + 'km';
}
/* 地图模型（纯函数，可单测）：按游览顺序编号；总览下多天同时显示、按天着色；
   路段只连同一天内的相邻点（不画跨天长线）；距离用 haversine 直线距离。 */
function buildMapModel(trip, mapDay) {
  var days = dayList(trip);
  var perDay = days.map(function (d) {
    return (trip.stops || []).filter(function (s) { return s.date === d && !s.seg; })
      .sort(function (a, b) { return (a.time || '').localeCompare(b.time || ''); })
      .map(function (s) {
        var c = spotCoordFor(s);
        return { stop: s, lat: c ? c.lat : null, lng: c ? c.lng : null, precise: c ? c.precise : false, source: c ? c.source : '' };
      }).filter(function (p) { return p.lat != null && p.lng != null; });
  });
  var shown = [];
  perDay.forEach(function (list, di) {
    if (mapDay === 'all' || days[di] === mapDay) {
      list.forEach(function (p) {
        shown.push({
          id: p.stop.id, name: p.stop.place, time: p.stop.time || '', cat: p.stop.cat || '景点',
          city: p.stop.city || '', lat: p.lat, lng: p.lng, precise: p.precise, source: p.source,
          dayIndex: di, date: days[di], num: shown.length + 1, color: MAP_DAY_COLORS[di % MAP_DAY_COLORS.length]
        });
      });
    }
  });
  var legs = [];
  for (var i = 0; i + 1 < shown.length; i++) {
    if (shown[i].date !== shown[i + 1].date) continue;
    var km = haversineKm(shown[i].lat, shown[i].lng, shown[i + 1].lat, shown[i + 1].lng);
    legs.push({ fromId: shown[i].id, toId: shown[i + 1].id, fromNum: shown[i].num, toNum: shown[i + 1].num, km: km, label: fmtLegKm(km), color: shown[i].color });
  }
  var totalKm = legs.reduce(function (s, l) { return s + l.km; }, 0);
  return { days: days, perDay: perDay, shown: shown, legs: legs, totalKm: totalKm, mapDay: mapDay };
}
function ensureLeaflet() {
  if (typeof window !== 'undefined' && window.L) return Promise.resolve(window.L);
  if (typeof window !== 'undefined' && window.__leafletStub) return Promise.resolve(window.__leafletStub); /* jsdom 测试桩 */
  if (typeof window !== 'undefined' && window.__leafletFail) return Promise.reject(new Error('leaflet blocked (test)'));
  if (leafletPromise) return leafletPromise;
  leafletPromise = new Promise(function (resolve, reject) {
    var done = false;
    var timer = setTimeout(function () { if (!done) { done = true; reject(new Error('leaflet load timeout')); } }, 8000);
    try {
      var link = document.createElement('link');
      link.rel = 'stylesheet'; link.href = 'vendor/leaflet/leaflet.css';
      document.head.appendChild(link);
      var s = document.createElement('script');
      s.src = 'vendor/leaflet/leaflet.js';
      s.onload = function () { if (!done) { done = true; clearTimeout(timer); resolve(window.L); } };
      s.onerror = function () { if (!done) { done = true; clearTimeout(timer); reject(new Error('leaflet load error')); } };
      document.head.appendChild(s);
    } catch (e) {
      if (!done) { done = true; clearTimeout(timer); reject(e); }
    }
  });
  leafletPromise.catch(function () { leafletPromise = null; });
  return leafletPromise;
}
function showMapStatus(msg) {
  var el = $('map-status');
  if (!el) return;
  if (!msg) { el.style.display = 'none'; el.textContent = ''; return; }
  el.textContent = msg;
  el.style.display = 'block';
}
function mapMarkerHtml(m, selected) {
  var approxCls = m.precise ? '' : ' approx';
  return '<div class="mn-circle' + (selected ? ' sel' : '') + approxCls + '" style="background:' + m.color + '">' + m.num + '</div>' +
    '<div class="mn-bubble' + (selected ? ' sel' : '') + '">' + esc(m.name) + '</div>';
}
function mapRouteBarHtml(model) {
  if (!model.shown.length) return '<div class="map-route-empty">这一天还没有地点，先在列表里加几个地点吧</div>';
  var legByFrom = {};
  model.legs.forEach(function (l) { legByFrom[l.fromId] = l; });
  var html = '<div class="map-route-track">';
  model.shown.forEach(function (m, i) {
    html += '<span class="map-route-num" style="background:' + m.color + '" data-mapnum="' + m.id + '">' + m.num + '</span>';
    if (i + 1 < model.shown.length) {
      var leg = legByFrom[m.id];
      html += '<span class="map-route-seg">' + (leg ? '🔗 ' + leg.label : '· · ·') + '</span>';
    }
  });
  html += '</div><div class="map-route-total">共 ' + model.shown.length + ' 个地点 · 全程约 ' + model.totalKm.toFixed(2) + ' 公里（直线距离估算）</div>';
  return html;
}
function renderMapCards(model) {
  var box = $('map-cards');
  if (!box) return;
  if (!model.shown.length) { box.innerHTML = ''; return; }
  var legByFrom = {};
  model.legs.forEach(function (l) { legByFrom[l.fromId] = l; });
  box.innerHTML = model.shown.map(function (m, i) {
    var leg = legByFrom[m.id];
    var approx = m.precise ? '' : '<span class="tag">位置为城市中心估算</span>';
    return '<div class="map-card" data-mapcard="' + m.id + '">' +
      spotPhotoHtml(m.name, m.city, m.cat) +
      '<div class="map-card-info"><b><span class="map-card-num" style="background:' + m.color + '">' + m.num + '</span> ' + esc(m.name) + '</b>' +
      '<span>' + esc(m.date.slice(5)) + ' · ' + esc(m.time || '') + ' · ' + esc(m.city) + '</span>' +
      spotRatingHtml(m.name, m.city) +
      (leg ? '<span>到下一站约 ' + leg.label + '（直线距离估算）</span>' : (i === model.shown.length - 1 ? '<span>当天最后一站</span>' : '')) +
      approx + '</div>' +
      '<div class="map-card-btns"><button class="mini-btn" data-mapnav="' + m.id + '" title="导航">🧭</button>' +
      '<button class="mini-btn" data-mapdetail="' + m.id + '" title="详情">📖</button></div></div>';
  }).join('');
  box.querySelectorAll('[data-mapcard]').forEach(function (card) {
    card.addEventListener('click', function (e) {
      if (e.target.closest('[data-mapnav]') || e.target.closest('[data-mapdetail]')) return;
      selectMapStop(card.getAttribute('data-mapcard'), true);
    });
  });
  box.querySelectorAll('[data-mapnav]').forEach(function (b) {
    b.addEventListener('click', function () {
      var m = model.shown.filter(function (x) { return x.id === b.getAttribute('data-mapnav'); })[0];
      if (m) openNavSheet(m.name, m.lat, m.lng);
    });
  });
  box.querySelectorAll('[data-mapdetail]').forEach(function (b) {
    b.addEventListener('click', function () {
      var m = model.shown.filter(function (x) { return x.id === b.getAttribute('data-mapdetail'); })[0];
      if (m) openSpotDetail(m.city, m.name);
    });
  });
}
function selectMapStop(id, panTo) {
  document.querySelectorAll('#map-cards .map-card').forEach(function (c) {
    c.classList.toggle('on', c.getAttribute('data-mapcard') === id);
  });
  var card = document.querySelector('#map-cards .map-card[data-mapcard="' + id + '"]');
  if (card) {
    try { card.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }); } catch (e) { /* jsdom 下 scrollIntoView 可能不存在 */ }
  }
  if (!mapObj || !mapObj.markers) return;
  var target = null;
  mapObj.markers.forEach(function (mk) {
    if (mk._stopId === id) target = mk;
    else if (mk.setIcon && mk._iconBase) { try { mk.setIcon(mk._iconBase); } catch (e) {} }
  });
  if (target) {
    if (target.setIcon && target._iconSel) { try { target.setIcon(target._iconSel); } catch (e) {} }
    if (panTo && mapObj.map.panTo) { try { mapObj.map.panTo(target.getLatLng(), { animate: true }); } catch (e) {} }
  }
}
function setTileLayer(mode) {
  if (!mapObj) return;
  var L = mapObj.L, map = mapObj.map;
  if (mapObj.tileLayer) { try { map.removeLayer(mapObj.tileLayer); } catch (e) {} mapObj.tileLayer = null; }
  if (mapTileWatchdog) { clearTimeout(mapTileWatchdog); mapTileWatchdog = null; }
  mapObj.tileMode = mode;
  var layer;
  try {
    layer = L.tileLayer(TILE_URLS[mode], { maxZoom: 18, attribution: TILE_ATTR[mode] });
  } catch (e) { switchTileOrFallback(); return; }
  var errors = 0, loaded = 0;
  layer.on('tileerror', function () {
    if (!mapObj || mapObj.tileMode !== mode) return;
    errors++;
    if (errors >= 4) switchTileOrFallback();
  });
  layer.on('tileload', function () { loaded++; });
  try { layer.addTo(map); } catch (e) { switchTileOrFallback(); return; }
  mapObj.tileLayer = layer;
  mapTileWatchdog = setTimeout(function () {
    if (!mapObj || mapObj.tileMode !== mode) return;
    if (loaded === 0 && errors > 0) switchTileOrFallback();
  }, 6000);
}
function switchTileOrFallback() {
  if (!mapObj) return;
  if (mapObj.tileMode === 'amap') {
    showMapStatus('高德瓦片加载失败，已切换到备用图源（OpenStreetMap）');
    setTileLayer('osm');
  } else {
    var t = getTrip(state.tripId);
    var model = t ? buildMapModel(t, state.mapDay || 'all') : null;
    if (model) showMapFallback(model, '地图瓦片加载失败（可能离线），显示示意路线图');
  }
}
function showMapFallback(model, msg) {
  var fb = $('map-fallback');
  if (!fb) return;
  var m = $('map');
  if (m) m.style.display = 'none';
  /* 示意路线图是静态画布，地图工具栏（连线/居中/全屏）此时无用且会挡住右上角节点，先收起 */
  var tb = document.querySelector('.map-toolbar'); if (tb) tb.style.display = 'none';
  fb.style.display = 'block';
  showMapStatus(msg);
  fb.innerHTML = '<div class="map-fallback-head">🗺️ 示意路线图（离线可用）</div>' +
    '<canvas id="map-fallback-canvas" width="640" height="360"></canvas>' +
    '<div class="map-fallback-legs">' + model.shown.map(function (x) {
      var leg = null;
      model.legs.forEach(function (l) { if (l.fromId === x.id) leg = l; });
      return '<div class="map-fallback-row"><span class="map-route-num" style="background:' + x.color + '">' + x.num + '</span> ' + esc(x.name) +
        (leg ? ' <span class="map-fallback-leg">→ 约 ' + leg.label + '（直线距离估算）</span>' : '') + '</div>';
    }).join('') + '</div>' +
    '<button class="btn ghost block" id="btn-map-retry" type="button">🔄 重试加载地图</button>';
  drawSchematic(model);
  var rb = $('btn-map-retry');
  if (rb) rb.addEventListener('click', function () {
    if (mapObj) { mapObj.tileMode = null; mapObj.key = ''; }
    renderDetail();
  });
}
function hideMapFallback() {
  var fb = $('map-fallback');
  if (fb) { fb.style.display = 'none'; fb.innerHTML = ''; }
  var m = $('map');
  if (m) m.style.display = '';
  var tb = document.querySelector('.map-toolbar'); if (tb) tb.style.display = '';
}
function showMapEmpty() {
  hideMapFallback();
  var m = $('map');
  if (m) m.style.display = 'none';
  var tb = document.querySelector('.map-toolbar'); if (tb) tb.style.display = 'none';
  var fb = $('map-fallback');
  if (fb) {
    fb.style.display = 'block';
    fb.innerHTML = '<div class="empty"><span class="big">🗺️</span>这一天还没有地点<br>先在列表视图里加几个地点，再来看地图</div>';
  }
  var rb = $('map-route-bar'); if (rb) rb.innerHTML = '';
  var cb = $('map-cards'); if (cb) cb.innerHTML = '';
}
/* 示意路线图：在 Canvas 上按经纬度包围盒归一化画节点 + 连线 + 距离；
   无 2d 上下文（jsdom）时只保留下方文字列表，同样可用。 */
function drawSchematic(model) {
  var cv = $('map-fallback-canvas');
  if (!cv) return;
  var ctx = null;
  try { ctx = cv.getContext('2d'); } catch (e) { ctx = null; }
  if (!ctx) return;
  var W = cv.width, H = cv.height, PAD = 44;
  var lats = model.shown.map(function (x) { return x.lat; });
  var lngs = model.shown.map(function (x) { return x.lng; });
  var minLat = Math.min.apply(null, lats), maxLat = Math.max.apply(null, lats);
  var minLng = Math.min.apply(null, lngs), maxLng = Math.max.apply(null, lngs);
  if (maxLat - minLat < 0.001) { maxLat += 0.005; minLat -= 0.005; }
  if (maxLng - minLng < 0.001) { maxLng += 0.005; minLng -= 0.005; }
  function pt(x) {
    return {
      x: PAD + (x.lng - minLng) / (maxLng - minLng) * (W - PAD * 2),
      y: PAD + (maxLat - x.lat) / (maxLat - minLat) * (H - PAD * 2)
    };
  }
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#f4f5f7'; ctx.fillRect(0, 0, W, H);
  ctx.lineWidth = 3;
  var legLabels = [];
  var seenLegKeys = {};
  model.legs.forEach(function (l) {
    var a = model.shown.filter(function (x) { return x.id === l.fromId; })[0];
    var b = model.shown.filter(function (x) { return x.id === l.toId; })[0];
    if (!a || !b) return;
    var pa = pt(a), pb = pt(b);
    ctx.strokeStyle = a.color;
    ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
    /* 同一段路（同名起止点，如生成行程第 1 天与第 3 天重复景点）只标一次距离，避免标签成倍堆叠 */
    var legKey = a.name + '>' + b.name;
    if (seenLegKeys[legKey]) return;
    seenLegKeys[legKey] = 1;
    /* 段距离标签夹在画布内，先记下位置，最后统一画在最上层（不被节点圆盖住） */
    legLabels.push({
      label: l.label,
      x: Math.max(PAD, Math.min(W - PAD - 30, (pa.x + pb.x) / 2 + 6)),
      y: Math.max(18, (pa.y + pb.y) / 2 - 6)
    });
  });
  model.shown.forEach(function (x) {
    var p = pt(x);
    ctx.fillStyle = x.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, 14, 0, Math.PI * 2); ctx.fill();
    /* 白圈描边：同一景点多天重复时，后画的圆也不会把先画的完全盖住 */
    ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff';
    ctx.beginPath(); ctx.arc(p.x, p.y, 14, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(x.num), p.x, p.y + 1);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    /* 画布上只画编号 + 段距离，不画景点名：同城多点密集时名字会糊成一团；
       名字与距离见下方文字列表（编号一一对应）。 */
  });
  /* 段距离标签最后画在最上层，带白底，压在线条/节点之上也清晰可读；
     同簇多段的中点接近时纵向错开，避免标签互相遮挡；实在放不下就跳过该标签（下方文字列表里仍有距离） */
  ctx.font = 'bold 15px sans-serif';
  var placed = [];
  legLabels.forEach(function (t) {
    var tw = ctx.measureText(t.label).width;
    var x = Math.min(t.x, W - 6 - tw); /* 量完宽再夹一次，标签整体不超出右缘 */
    var y = t.y;
    var ok = false;
    for (var k = 0; k < 12; k++) {
      var rect = { x0: x - 3, y0: y - 14, x1: x + tw + 3, y1: y + 5 };
      var hit = placed.some(function (r) { return rect.x0 < r.x1 && rect.x1 > r.x0 && rect.y0 < r.y1 && rect.y1 > r.y0; });
      if (!hit) { ok = true; break; }
      y += 22;
      if (y > H - 8) break;
    }
    if (!ok) return;
    placed.push({ x0: x - 3, y0: y - 14, x1: x + tw + 3, y1: y + 5 });
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.fillRect(x - 3, y - 14, tw + 6, 19);
    ctx.fillStyle = '#1d2333';
    ctx.fillText(t.label, x, y);
  });
}
function updateMapContent(L, model) {
  var map = mapObj.map;
  mapObj.markers.forEach(function (mk) { try { map.removeLayer(mk); } catch (e) {} });
  mapObj.markers = [];
  (mapObj.polylines || []).forEach(function (line) { try { map.removeLayer(line); } catch (e) {} });
  mapObj.polylines = [];
  if (!mapObj.tileLayer) setTileLayer('amap');
  /* 路线：同一天内的相邻点连线（按天着色）；连线开关控制全部路线 */
  var ptsByDay = {};
  model.shown.forEach(function (m) { (ptsByDay[m.date] = ptsByDay[m.date] || []).push([m.lat, m.lng]); });
  Object.keys(ptsByDay).forEach(function (d) {
    var pts = ptsByDay[d];
    if (pts.length < 2) return;
    var color = model.shown.filter(function (m) { return m.date === d; })[0].color;
    var line = L.polyline(pts, { color: color, weight: 4, opacity: 0.85 });
    if (mapShowLines) { try { line.addTo(map); } catch (e) {} }
    mapObj.polylines.push(line);
  });
  model.shown.forEach(function (m) {
    var base = L.divIcon({ className: 'map-num-marker', html: mapMarkerHtml(m, false), iconSize: [34, 34], iconAnchor: [17, 17] });
    var sel = L.divIcon({ className: 'map-num-marker', html: mapMarkerHtml(m, true), iconSize: [34, 34], iconAnchor: [17, 17] });
    var mk = L.marker([m.lat, m.lng], { icon: base });
    mk._stopId = m.id; mk._iconBase = base; mk._iconSel = sel;
    mk.on('click', function () { selectMapStop(m.id, false); });
    try { mk.addTo(map); } catch (e) {}
    mapObj.markers.push(mk);
  });
  if (model.shown.length) selectMapStop(model.shown[0].id, false);
}
function initOrUpdateMap(L, model) {
  var el = $('map');
  if (!el) return;
  hideMapFallback();
  showMapStatus(null);
  var key = model.mapDay + '|' + model.shown.map(function (m) { return m.id; }).join(',');
  if (!mapObj) {
    var map;
    try {
      map = L.map('map', { zoomControl: false });
    } catch (e) { showMapFallback(model, '地图初始化失败，显示示意路线图'); return; }
    mapObj = { L: L, map: map, tileLayer: null, tileMode: null, markers: [], polylines: [], key: '' };
  }
  var keyChanged = (mapObj.key !== key);
  if (keyChanged) {
    updateMapContent(L, model);
    mapObj.key = key;
    try {
      if (model.shown.length === 1) map.setView([model.shown[0].lat, model.shown[0].lng], 14);
      else {
        var bounds = L.latLngBounds(model.shown.map(function (m) { return [m.lat, m.lng]; }));
        if (bounds.isValid && bounds.isValid()) map.fitBounds(bounds, { padding: [30, 30] });
      }
    } catch (e) { /* 单点/越界时保持当前视图 */ }
  }
  /* 容器刚从 display:none 切回来时 Leaflet 尺寸为 0，必须 invalidateSize */
  setTimeout(function () { try { if (mapObj) mapObj.map.invalidateSize(); } catch (e) {} }, 60);
}
function renderMapView(t, days) {
  ensureSpotData();
  var model = buildMapModel(t, state.mapDay || 'all');
  var tabsHtml = '<button class="map-day-tab' + (model.mapDay === 'all' ? ' on' : '') + '" data-mapday="all" type="button">总览</button>' +
    days.map(function (d, i) {
      return '<button class="map-day-tab' + (model.mapDay === d ? ' on' : '') + '" data-mapday="' + d + '" type="button">D' + (i + 1) + ' ' + dayLabel(d) + '</button>';
    }).join('');
  $('map-day-tabs').innerHTML = tabsHtml;
  $('map-day-tabs').querySelectorAll('[data-mapday]').forEach(function (b) {
    b.addEventListener('click', function () { state.mapDay = b.getAttribute('data-mapday'); renderDetail(); });
  });
  $('map-route-bar').innerHTML = mapRouteBarHtml(model);
  renderMapCards(model);
  if (!model.shown.length) { showMapEmpty(); return; }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    showMapFallback(model, '网络不可用，地图无法加载，显示示意路线图');
    return;
  }
  showMapStatus('地图加载中…');
  ensureLeaflet().then(function (L) {
    if (state.planView !== 'map' || currentViewId !== 'view-detail') return; /* 用户已切走 */
    initOrUpdateMap(L, model);
  }).catch(function () {
    if (state.planView !== 'map') return;
    showMapFallback(model, '地图库加载失败，显示示意路线图');
  });
}
function setPlanView(v) {
  if (state.planView === v) return;
  state.planView = v;
  if (v === 'map') state.mapDay = state.mapDay || 'all';
  renderDetail();
}

/* ---------- 行程页签 ---------- */
function renderPlan(t, days) {
  $('day-tabs').innerHTML = days.map(function (d, i) {
    return '<button class="day-tab' + (d === state.day ? ' on' : '') + '" data-day="' + d + '">D' + (i + 1) + ' ' + dayLabel(d) + '</button>';
  }).join('');
  $('day-tabs').querySelectorAll('.day-tab').forEach(function (b) {
    b.addEventListener('click', function () { state.day = b.getAttribute('data-day'); renderDetail(); });
  });
  var dc = dayCityMap(t)[state.day];
  var dayCityHtml = dc
    ? '<div class="day-city">📍 ' + esc(dc.name) + ' · 在本城市第 ' + dc.dayInCity + ' 天 / 共 ' + dc.cityDays + ' 天</div>'
    : '';
  var stops = (t.stops || []).filter(function (s) { return s.date === state.day; })
    .sort(function (a, b) { return (a.time || '').localeCompare(b.time || ''); });
  var overviewHtml = dayOverviewHtml(stops);
  var originBannerHtml = (state.day === days[0] && t.originText)
    ? '<div class="origin-banner">📍 ' + esc(t.originText) + '</div>' : '';
  var weatherHtml = '';
  if (dc) {
    weatherHtml = '<div class="weather-chip" id="day-weather">🌤️ 天气加载中…</div>';
    loadDayWeather(t, state.day, dc.name);
  }
  var guideHtml = '';
  var dc0 = dayCityMap(t)[state.day];
  if (dc0) {
    guideHtml = '<details class="guide-card"><summary>📖 ' + esc(dc0.name) + ' 城市攻略（打卡 / 美食 / 住宿 / 交通 / 逐日）</summary>' + cityGuideHtml(dc0.name) + '</details>';
  }
  /* v1.3.4 第二阶段：列表 / 地图视图切换 */
  var isMap = state.planView === 'map';
  document.querySelectorAll('[data-planview]').forEach(function (b) {
    b.classList.toggle('on', b.getAttribute('data-planview') === (isMap ? 'map' : 'list'));
  });
  $('day-tabs').style.display = isMap ? 'none' : '';
  $('timeline').style.display = isMap ? 'none' : '';
  $('btn-add-stop').style.display = isMap ? 'none' : '';
  $('map-view').style.display = isMap ? 'block' : 'none';
  if (isMap) {
    $('plan-empty').style.display = 'none';
    renderMapView(t, days);
    return;
  }
  $('plan-empty').style.display = stops.length ? 'none' : 'block';
  /* v1.3.4 一键规划最优路线：当天 ≥2 个非交通地点时出现 */
  var daySpots = stops.filter(function (s) { return !s.seg; });
  var lastRp = (state.lastRoutePlan && state.lastRoutePlan.date === state.day) ? state.lastRoutePlan.text : '';
  var routeBarHtml = daySpots.length >= 2
    ? '<div class="route-bar"><button class="btn block" id="btn-route-plan" type="button">🧭 一键规划最优路线</button>' +
      '<div class="route-result" id="route-result"' + (lastRp ? '' : ' style="display:none"') + '>' + lastRp + '</div></div>'
    : '';
  /* 每天只属于一个城市，dayCity 横条已经标明城市，不再逐条重复城市 chip */
  var html = '';
  stops.forEach(function (s) {
    var posInDay = s.seg ? -1 : daySpots.indexOf(s);
    if (s.seg) {
      var icon = (s.note || '').indexOf('飞机') > -1 ? '✈️' : '🚄';
      html += '<div class="stop seg">' +
        '<span class="time">' + esc(s.time || '') + '</span>' +
        '<h4>' + icon + ' ' + esc(s.place) + '</h4>' +
        (s.note ? '<div class="note">' + esc(s.note) + '</div>' : '') +
        '<div class="meta"><span class="tag">交通</span>' +
        '<span class="stop-actions">' +
        '<button class="mini-btn" data-nav="' + s.id + '" title="导航">🧭</button>' +
        '<button class="mini-btn" data-edit="' + s.id + '">✏️</button>' +
        '<button class="mini-btn" data-delstop="' + s.id + '">🗑️</button>' +
        '</span></div></div>';
    } else {
      html += '<div class="stop">' +
        '<span class="time">' + esc(s.time || '') + '</span>' +
        '<h4>' + (CAT_ICON[s.cat] || '📌') + ' ' + esc(s.place) + '</h4>' +
        (s.note ? '<div class="note">' + esc(s.note) + '</div>' : '') +
        '<div class="meta"><span class="tag">' + esc(s.cat) + '</span>' +
        (s.no ? '<span class="train-no">' + esc(s.no) + '</span>' : '') +
        '<span class="stop-actions">' +
        '<button class="move-btn" data-moveup="' + s.id + '" title="上移一位"' + (posInDay <= 0 ? ' disabled' : '') + '>↑</button>' +
        '<button class="move-btn" data-movedown="' + s.id + '" title="下移一位"' + (posInDay >= daySpots.length - 1 ? ' disabled' : '') + '>↓</button>' +
        '<button class="mini-btn" data-nav="' + s.id + '" title="导航">🧭</button>' +
        '<button class="mini-btn" data-edit="' + s.id + '">✏️</button>' +
        '<button class="mini-btn" data-delstop="' + s.id + '">🗑️</button>' +
        '</span></div></div>';
    }
    if (s.legKm != null) {
      html += '<div class="route-leg">🧭 到下一站约 ' + Number(s.legKm).toFixed(1) + ' 公里（直线距离估算）</div>';
    } else if (s.transit) {
      html += '<div class="transit-line">🚇 到下一站 ' + esc(s.transit) + '</div>';
    }
  });
  /* 当天所属城市的推荐地点：没排进今天的，点一下直接加进今天 */
  var recHtml = '';
  if (dc) {
    var rInfo = cityInfo(dc.name);
    var rSpots = rInfo ? rInfo.spots : genericSpots(dc.name);
    var inDay = stops.map(function (s) { return s.place; });
    var missing = rSpots.filter(function (sp) { return inDay.indexOf(sp[0]) === -1; });
    if (missing.length) {
      recHtml = '<div class="day-recs"><h4>📍 ' + esc(dc.name) + ' 推荐 · 点一下加进今天</h4>' +
        missing.map(function (sp) {
          return '<div class="spot-row">' + spotPhotoHtml(sp[0], dc.name, sp[3]) + '<div class="spot-info"><b class="spot-name" data-spotdetail="' + esc(dc.name) + '|' + esc(sp[0]) + '">' + esc(sp[0]) + '</b> <span class="tag">' + esc(sp[3]) + '</span>' +
            '<p>' + esc(sp[5]) + ' · 建议游玩约' + sp[4] + '小时</p>' + spotRatingHtml(sp[0], dc.name) + '</div>' +
            '<button class="wish-btn' + (isWishlisted(dc.name, sp[0]) ? ' on' : '') + '" data-wish="' + esc(dc.name) + '|' + esc(sp[0]) + '" type="button">' + (isWishlisted(dc.name, sp[0]) ? '❤️ 已收藏' : '🤍 想去') + '</button>' +
            '<button class="spot-toggle" data-addspot="' + esc(sp[0]) + '" data-addcat="' + esc(sp[3]) + '" data-addnote="' + esc(sp[5] + '（建议游玩约' + sp[4] + '小时）') + '" type="button">＋ 加入</button></div>';
        }).join('') + '</div>';
    }
  }
  $('timeline').innerHTML = routeBarHtml + dayCityHtml + originBannerHtml + weatherHtml + overviewHtml + guideHtml + html + recHtml;
  /* v1.3.4：一键规划最优路线 + 手动 ↑ ↓ 调顺序 */
  var rpBtn = $('btn-route-plan');
  if (rpBtn) rpBtn.addEventListener('click', function () {
    var res = applyOptimalRoute(t, state.day);
    if (!res) { toast('能规划的地点不足 2 个'); return; }
    var names = res.order.map(function (id) {
      var s = (t.stops || []).filter(function (x) { return x.id === id; })[0];
      return s ? s.place : '';
    }).filter(Boolean);
    var fromTxt = (res.legs.length && res.legs[0].fromId === null) ? '从我的位置出发，' : '';
    state.lastRoutePlan = {
      date: state.day,
      text: fromTxt + '已按最近距离排好顺序：<b>' + esc(names.join(' → ')) + '</b>，全程约 <b>' + res.totalKm.toFixed(1) + ' 公里</b>（直线距离估算' + (res.usedCityCenter ? '；部分地点无精确坐标，用城市中心估算' : '') + '）。点 ↑ ↓ 可再手动调整顺序。'
    };
    renderDetail();
    toast('已按最优路线排好顺序');
  });
  $('timeline').querySelectorAll('[data-moveup]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (moveStop(t, b.getAttribute('data-moveup'), -1)) { state.lastRoutePlan = null; renderDetail(); }
      else toast('已经是当天的第一个了');
    });
  });
  $('timeline').querySelectorAll('[data-movedown]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (moveStop(t, b.getAttribute('data-movedown'), 1)) { state.lastRoutePlan = null; renderDetail(); }
      else toast('已经是当天的最后一个了');
    });
  });
  $('timeline').querySelectorAll('[data-addspot]').forEach(function (b) {
    b.addEventListener('click', function () {
      var lastTime = '09:00';
      if (stops.length) {
        var lt = stops[stops.length - 1].time || '09:00';
        var parts = lt.split(':');
        var h = Math.min(21, (+parts[0] || 9) + 2);
        lastTime = (h < 10 ? '0' + h : '' + h) + ':' + (parts[1] || '00');
      }
      var dc2 = dayCityMap(t)[state.day];
      t.stops = t.stops || [];
      t.stops.push({
        id: uid(), date: state.day, time: lastTime,
        place: b.getAttribute('data-addspot'), cat: b.getAttribute('data-addcat') || '景点',
        no: '', note: b.getAttribute('data-addnote') || '',
        city: dc2 ? dc2.name : ''
      });
      clearDayLegs(t, state.day); state.lastRoutePlan = null; /* 新加地点后旧的路段距离失效 */
      saveStore(); renderDetail(); toast('已加入今天的行程');
    });
  });
  $('timeline').querySelectorAll('[data-spotdetail]').forEach(function (b) {
    b.addEventListener('click', function () {
      var parts = b.getAttribute('data-spotdetail').split('|');
      openSpotDetail(parts[0], parts.slice(1).join('|'));
    });
  });
  $('timeline').querySelectorAll('[data-edit]').forEach(function (b) {
    b.addEventListener('click', function () { openStopSheet(b.getAttribute('data-edit')); });
  });
  $('timeline').querySelectorAll('[data-delstop]').forEach(function (b) {
    b.addEventListener('click', function () {
      t.stops = t.stops.filter(function (s) { return s.id !== b.getAttribute('data-delstop'); });
      clearDayLegs(t, state.day); state.lastRoutePlan = null;
      saveStore(); renderDetail(); toast('已删除');
    });
  });
  $('timeline').querySelectorAll('[data-nav]').forEach(function (b) {
    b.addEventListener('click', function () {
      var s = (t.stops || []).find(function (x) { return x.id === b.getAttribute('data-nav'); });
      if (!s) return;
      var lat = s.lat, lng = s.lng;
      var destName = s.place;
      if (s.seg && destName.indexOf(' → ') > -1) destName = destName.split(' → ')[1];
      if ((!lat || !lng) && s.city) { var ci = cityInfo(s.city); if (ci) { lat = ci.lat; lng = ci.lng; } }
      openNavSheet(destName, lat, lng);
    });
  });
  $('timeline').querySelectorAll('[data-wish]').forEach(function (b) {
    b.addEventListener('click', function () {
      var parts = b.getAttribute('data-wish').split('|');
      toggleWishlist(parts[0], parts.slice(1).join('|'));
      renderDetail();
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
  var dc = dayCityMap(t)[state.day];
  var data = {
    time: $('s-time').value || '09:00',
    cat: $('s-cat').value,
    place: place,
    no: $('s-no').value.trim().toUpperCase(),
    note: $('s-note').value.trim(),
    city: dc ? dc.name : ''
  };
  if (state.editStopId) {
    var s = (t.stops || []).find(function (x) { return x.id === state.editStopId; });
    if (s) Object.assign(s, data);
  } else {
    t.stops = t.stops || [];
    t.stops.push(Object.assign({ id: uid(), date: state.day }, data));
  }
  clearDayLegs(t, state.day); state.lastRoutePlan = null; /* 改地点后旧的路段距离失效 */
  saveStore(); closeSheet('sheet-stop'); renderDetail(); toast('已保存');
}

/* ---------- 记账页签 ---------- */
function renderExpense(t) {
  renderBudget(t);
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
        return '<div class="row"><span>' + (CAT_ICON[c] || '📌') + ' ' + esc(c) + '</span><span><b>' + money(cats[c]) + '</b> · ' + pct + '%</span></div>' +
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
  var pct = list.length ? Math.round(done / list.length * 100) : 0;
  $('pack-progress').innerHTML = '已准备 <b>' + done + '/' + list.length + '</b> 件' + (list.length ? ' · ' + pct + '%' : '') +
    '<div class="pack-bar"><i style="width:' + pct + '%"></i></div>';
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

/* ---------- 每天选点：按距离聚类 ---------- */
var FAR_FROM_CENTER_KM = 50;  /* 距市中心 50 公里以上算远郊大景点 */
var DAY_MAX_LEG_KM = 40;      /* 同一天内相邻景点直线距离上限 */
function spotCenterKm(sp, center) {
  if (!sp[1] || !sp[2] || !center || !center.lat) return 0;
  return haversineKm(center.lat, center.lng, sp[1], sp[2]);
}
function spotKm(a, b) {
  if (!a[1] || !a[2] || !b[1] || !b[2]) return 0;
  return haversineKm(a[1], a[2], b[1], b[2]);
}
/* 每天按距离聚类选点：
   - 远郊大景点（距市中心 ≥50 公里）尽量排在行程后段，单独占一天，只搭配 40 公里内的点；
   - 市内日以第一个未用点为锚，最近邻贪心取点，腿长超 40 公里就停；
   - 点用完一轮后允许重复。 */
function clusterDaySpots(spots, used, center, daysLeft) {
  var near = [], far = [];
  spots.forEach(function (sp) {
    (spotCenterKm(sp, center) >= FAR_FROM_CENTER_KM ? far : near).push(sp);
  });
  var unused = function (arr) { return arr.filter(function (sp) { return !used.has(sp); }); };
  var unNear = unused(near), unFar = unused(far);
  if (!unNear.length && !unFar.length) { used.clear(); unNear = near.slice(); unFar = far.slice(); }
  var day = [];
  var pickFar = unFar.length > 0 && (daysLeft <= unFar.length || !unNear.length);
  if (pickFar) {
    var anchor = unFar[0];
    day.push(anchor); used.add(anchor);
    while (day.length < 4) {
      var last = day[day.length - 1];
      var cands = spots.filter(function (sp) { return !used.has(sp) && spotKm(last, sp) <= DAY_MAX_LEG_KM; });
      if (!cands.length) break;
      cands.sort(function (a, b) { return spotKm(last, a) - spotKm(last, b); });
      var nx = cands[0]; day.push(nx); used.add(nx);
    }
    return day;
  }
  var start = unNear[0] || unFar[0];
  if (!start) return day;
  day.push(start); used.add(start);
  while (day.length < 4) {
    var last2 = day[day.length - 1];
    var cands2 = spots.filter(function (sp) { return !used.has(sp) && spotCenterKm(sp, center) < FAR_FROM_CENTER_KM; });
    if (!cands2.length) break;
    cands2.sort(function (a, b) { return spotKm(last2, a) - spotKm(last2, b); });
    if (spotKm(last2, cands2[0]) > DAY_MAX_LEG_KM) break;
    var nx2 = cands2[0]; day.push(nx2); used.add(nx2);
  }
  return day;
}

/* ---------- AI 生成行程（本地模板，无服务器） ---------- */
function aiGenerate(opts) {
  var t = getTrip(state.tripId); if (!t) return;
  var days = dayList(t);
  if ((t.stops || []).length && !confirm('已有 ' + t.stops.length + ' 个行程点，生成将清空并替换全部行程，确定吗？')) return;
  var pace = (opts && opts.pace) || $('ai-pace').value;
  var pref = (opts && opts.pref) || $('ai-pref').value;
  var cities = tripCityList(t);
  var TIMES = ['09:00', '11:00', '13:30', '16:00'];
  var stops = [];
  /* v1.3.1：定位出发段放在行程开头 */
  if (t.originGeo && cities.length && days.length) {
    var est0 = originEstimateText(t.originGeo.lat, t.originGeo.lng, cities[0].name);
    stops.push({
      id: uid(), date: days[0], time: '06:00',
      place: '我的位置 → ' + cities[0].name,
      cat: '交通', no: '', note: (est0 || '从我的位置出发') + '（估算）',
      city: cities[0].name, seg: true
    });
  }
  var dayIdx = 0;
  cities.forEach(function (c, ci) {
    var info = cityInfo(c.name);
    var spots = info ? info.spots.slice() : genericSpots(c.name);
    /* 多城市规划页挑过地点：只用挑中的推荐地点（没挑过则全用） */
    if (t.spotPick && t.spotPick[c.name]) {
      var pickNames = t.spotPick[c.name];
      var pickedSpots = spots.filter(function (sp) { return pickNames.indexOf(sp[0]) > -1; });
      if (pickedSpots.length) spots = pickedSpots;
    }
    var usedSpots = new Set();
    for (var d = 0; d < c.days; d++) {
      if (dayIdx >= days.length) break;
      var date = days[dayIdx];
      /* 每天按距离聚类取点：最近邻贪心，远郊大景点单独占一天 */
      var daySpots = clusterDaySpots(spots, usedSpots, info, c.days - d);
      var items = daySpots.map(function (sp, i) {
        return {
          id: uid(), date: date, time: TIMES[i] || '17:00', place: sp[0], cat: sp[3], no: '',
          note: sp[5] + '（建议游玩约' + sp[4] + '小时）', city: c.name, lat: sp[1], lng: sp[2]
        };
      });
      if (pace === 'relaxed') items = items.slice(0, 3);
      if (pace === 'fast') items.push({ id: uid(), date: date, time: '19:30', place: c.name + '夜市 / 夜游', cat: '其他', no: '', note: '特种兵加场', city: c.name });
      if (pref === 'sight') {
        var foodSeen = false;
        items = items.filter(function (it) {
          if (it.cat !== '美食') return true;
          if (foodSeen) return false; foodSeen = true; return true;
        });
      }
      if (pref === 'food') {
        var sightSeen = false;
        items = items.filter(function (it) {
          if (it.cat !== '景点') return true;
          if (sightSeen) return false; sightSeen = true; return true;
        });
      }
      /* 同一天内相邻景点之间：地铁 / 打车用时（估算） */
      items.forEach(function (it, i) {
        if (i < items.length - 1 && it.lat && items[i + 1].lat) {
          it.transit = transitEstimate(it.lat, it.lng, items[i + 1].lat, items[i + 1].lng).text;
        }
        stops.push(it);
      });
      /* 城市之间：在本城市最后一天傍晚插入交通段 */
      if (ci < cities.length - 1 && d === c.days - 1) {
        var next = cityInfo(cities[ci + 1].name);
        var note;
        var e = (info && next) ? interCityEstimate(info, next) : null;
        if (e) {
          note = e.mode + '约' + e.hours + '小时（估算，直线距离约' + Math.round(e.km) + '公里）';
        } else {
          note = '出发去下一站，提前查好班次（估算）';
        }
        stops.push({
          id: uid(), date: date, time: '17:30', place: c.name + ' → ' + cities[ci + 1].name,
          cat: '交通', no: '', note: note, city: c.name, seg: true
        });
      }
      dayIdx++;
    }
  });
  t.stops = stops;
  saveStore();
  state.day = days[0]; state.tab = 'plan';
  showView('view-detail');
  renderDetail();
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
  var dc = dayCityMap(t)[day];
  t.stops = t.stops || [];
  picked.forEach(function (it) {
    t.stops.push({ id: uid(), date: day, time: it.time, place: it.place, cat: '交通', no: it.no, note: it.note, city: dc ? dc.name : '' });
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
    var dc = dayCityMap(t)[date];
    t.stops.push({ id: uid(), date: date, time: it.time, place: it.place, cat: it.cat, no: '', note: it.note, city: dc ? dc.name : '' });
  });
  saveStore();
  state.noteParsed = []; $('note-text').value = ''; renderNotePreview();
  state.tab = 'plan'; renderDetail();
  toast('已加入 ' + picked.length + ' 条行程');
}
function renderTools(t, days) {
  renderAiResult();
  $('order-day').innerHTML = days.map(function (d, i) {
    return '<option value="' + d + '">D' + (i + 1) + ' ' + dayLabel(d) + '</option>';
  }).join('');
}

/* ---------- 事件绑定 ---------- */
function bind() {
  $('city-datalist').innerHTML = POPULAR_CITIES.concat(CITY_INDEX.filter(function (it) { return it.lv === 'city'; }).map(function (it) { return it.n; })).filter(function (v, i, a) { return a.indexOf(v) === i; }).map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');

  /* v1.3.6：新建入口改为 Gooh 式单页表单（旧弹层 openNewTrip/saveTrip 保留，供旧流程与测试调用） */
  $('btn-new-trip').addEventListener('click', openCreateFlow);
  $('btn-new-trip-2').addEventListener('click', openCreateFlow);
  /* v1.3.5 补丁：高德 Key 由用户在设置页填写、只存本机 */
  $('btn-amap-key-save').addEventListener('click', saveAmapKeyFromSettings);
  $('btn-amap-key-clear').addEventListener('click', function () {
    clearStoredAmapKey();
    renderAmapKeySettings();
    toast('高德 Key 已清除，联网搜索将回落到内置景点');
  });
  renderAmapKeySettings();
  $('nav-trips').addEventListener('click', function () { state.tripId = null; showView('view-trips'); renderTrips(); });
  $('nav-new').addEventListener('click', openCreateFlow);

  /* 多城市规划页 */
  $('btn-open-planner').addEventListener('click', openPlanner);
  $('nav-planner').addEventListener('click', openPlanner);
  $('btn-planner-back').addEventListener('click', function () { showView('view-trips'); renderTrips(); });
  $('pl-origin').addEventListener('change', function () { if (planner) planner.origin = $('pl-origin').value.trim(); });
  $('pl-start').addEventListener('change', function () { if (planner) { planner.start = $('pl-start').value; renderPlanner(); } });
  $('pl-people').addEventListener('change', function () { if (planner) planner.people = $('pl-people').value; });
  $('pl-city-search').addEventListener('input', renderPlanner);
  /* v1.3.5：联网搜景点（输入防抖 450ms + 回车/按钮立即搜 + 范围切换后重搜） */
  var spotSearchTimer = null;
  $('pl-spot-search').addEventListener('input', function () {
    clearTimeout(spotSearchTimer);
    spotSearchTimer = setTimeout(function () { runSpotSearch(1); }, 450);
  });
  $('pl-spot-search').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); clearTimeout(spotSearchTimer); runSpotSearch(1); }
  });
  $('btn-pl-spot-search').addEventListener('click', function () { clearTimeout(spotSearchTimer); runSpotSearch(1); });
  $('pl-spot-city').addEventListener('change', function () { if (($('pl-spot-search').value || '').trim()) runSpotSearch(1); });
  $('btn-pl-sort').addEventListener('click', plannerSort);
  $('btn-pl-generate').addEventListener('click', plannerGenerate);
  $('btn-pl-locate').addEventListener('click', locateMe);
  $('btn-pl-locate-retry').addEventListener('click', locateMe);
  $('nav-wish').addEventListener('click', function () { showView('view-wishlist'); renderWishlist(); });
  $('btn-nav-amap').addEventListener('click', function () { openNavApp('amap'); });
  $('btn-nav-baidu').addEventListener('click', function () { openNavApp('baidu'); });
  $('btn-nav-web').addEventListener('click', function () { openNavApp('web'); });
  $('btn-nav-cancel').addEventListener('click', function () { closeSheet('sheet-nav'); });

  $('btn-trip-cancel').addEventListener('click', function () { closeSheet('sheet-trip'); });
  $('btn-trip-save').addEventListener('click', saveTrip);
  $('btn-add-city').addEventListener('click', function () {
    formCities.push({ name: '', days: '' });
    renderCityRows();
  });
  $('btn-smart-sort').addEventListener('click', smartSortForm);
  $('f-start').addEventListener('change', updateTripDates);

  document.querySelectorAll('.tabs .tab').forEach(function (b) {
    b.addEventListener('click', function () { switchTab(b.getAttribute('data-tab')); });
  });

  /* v1.3.4 第二阶段：列表 / 地图视图切换 + 地图工具栏 */
  document.querySelectorAll('[data-planview]').forEach(function (b) {
    b.addEventListener('click', function () { setPlanView(b.getAttribute('data-planview')); });
  });
  $('btn-map-lines').addEventListener('click', function () {
    mapShowLines = !mapShowLines;
    $('btn-map-lines').classList.toggle('on', mapShowLines);
    if (mapObj && mapObj.polylines) {
      mapObj.polylines.forEach(function (line) {
        try { if (mapShowLines) line.addTo(mapObj.map); else mapObj.map.removeLayer(line); } catch (e) {}
      });
    }
  });
  $('btn-map-center').addEventListener('click', function () {
    if (mapObj) mapObj.key = ''; /* 下次渲染时重新缩放到全部路线 */
    renderDetail();
  });
  $('btn-map-full').addEventListener('click', function () {
    var w = $('map-wrap');
    if (!w) return;
    w.classList.toggle('map-fullscreen');
    setTimeout(function () { try { if (mapObj) mapObj.map.invalidateSize(); } catch (e) {} }, 60);
  });
  /* v1.3.4 第二阶段：景点照片加载失败时按 data-fallbacks 链换下一张（v1.3.6：高德 → Wikimedia），
     链耗尽才换成占位图（捕获阶段监听资源错误） */
  document.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t.tagName === 'IMG' && t.classList.contains('spot-photo')) {
      var fb = t.getAttribute('data-fallbacks');
      if (fb) {
        try {
          var rest = JSON.parse(fb);
          if (rest && rest.length) {
            t.setAttribute('data-fallbacks', JSON.stringify(rest.slice(1)));
            t.src = rest[0];
            return;
          }
        } catch (err) { /* 解析失败则走占位图 */ }
      }
      var wrap = t.closest('.spot-thumb');
      if (wrap) {
        wrap.classList.add('ph');
        wrap.innerHTML = '<span class="spot-ph-emoji">🏞️</span><span class="spot-ph-text">照片加载失败</span>';
      }
    }
  }, true);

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

  $('btn-ai-generate').addEventListener('click', openAiQuiz);
  document.querySelectorAll('#sheet-quiz [data-q]').forEach(function (b) {
    b.addEventListener('click', function () {
      var q = b.getAttribute('data-q'), v = b.getAttribute('data-v');
      if (q === 'people') AI_QUIZ.people = +v;
      if (q === 'budget') AI_QUIZ.budget = v;
      if (q === 'pace') AI_QUIZ.pace = v;
      if (q === 'pref') AI_QUIZ.pref = v;
      document.querySelectorAll('#sheet-quiz [data-q="' + q + '"]').forEach(function (x) { x.classList.toggle('on', x === b); });
    });
  });
  $('btn-quiz-cancel').addEventListener('click', function () { closeSheet('sheet-quiz'); });
  $('btn-quiz-submit').addEventListener('click', submitAiQuiz);
  $('btn-spot-close').addEventListener('click', function () { closeSheet('sheet-spot'); });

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

  bindCreateFlow(); /* v1.3.6：新建行程照 Gooh 做 */
}

/* ---------- v1.3.0：状态栏 / 规划时间轴 / 推荐 Tab / 地点详情 / 城市攻略 / AI 问答 ---------- */
function initStatusBar() {
  /* Capacitor 原生层：让 WebView 不再画到状态栏下面（小米 15 居中挖孔会压住标题）。
     Web 端 / 插件不存在时静默降级，绝不报错；CSS 的 env(safe-area-inset-*) 是第二道兜底。 */
  function apply() {
    try {
      var C = window.Capacitor;
      var SB = C && C.Plugins && C.Plugins.StatusBar;
      if (!SB) return;
      if (SB.setOverlaysWebView) { var p = SB.setOverlaysWebView({ overlay: false }); if (p && p.catch) p.catch(function () {}); }
      if (SB.setBackgroundColor) { var p2 = SB.setBackgroundColor({ color: '#ffffff' }); if (p2 && p2.catch) p2.catch(function () {}); }
    } catch (e) { /* 降级：只靠 CSS safe-area */ }
  }
  apply();
  setTimeout(apply, 600);
}

/* 多城市时间轴：城市卡片横向排布，每城标天数，城市间交通单独成段 */
function plannerTimelineHtml() {
  var list = plannerCityList();
  if (!list.length) return '<div class="tl-empty">先选城市，这里会出现路线时间轴</div>';
  var html = '<div class="tl-track">';
  list.forEach(function (c, i) {
    var extra = cityExtra(c.name);
    var color = (extra && extra.theme) || '#0d9488';
    var gen = cityIsGeneric(c.name) ? '<span class="tag generic-tag">通用推荐</span>' : '';
    html += '<div class="tl-city" style="--city-color:' + color + '">' +
      '<div class="tl-dot">' + (i + 1) + '</div>' +
      '<b>' + esc(c.name) + '</b>' + gen +
      '<span>' + c.days + ' 天</span>' +
      '<button class="tl-jump" data-tl="' + i + '" type="button">看这城</button></div>';
    if (i < list.length - 1) {
      var a = CITY_DB[c.name], b = CITY_DB[list[i + 1].name];
      var seg = (a && b) ? interCityEstimate(a, b) : null;
      var segText = seg ? seg.mode + '约' + seg.hours + '小时' : '去下一站';
      html += '<div class="tl-seg"><span class="tl-line"></span><span class="tl-seg-label">' + segText + '</span></div>';
    }
  });
  return html + '</div>';
}
function plannerRecTab(city) { return (planner.recTab && planner.recTab[city]) || 'sight'; }
function plannerSetRecTab(city, tab) {
  planner.recTab = planner.recTab || {};
  planner.recTab[city] = tab;
  renderPlanner();
}
/* 规划页每个城市卡片的推荐内容：景点 / 美食 / 打卡 三个 Tab */
function plannerRecBody(city) {
  var tab = plannerRecTab(city);
  var info = cityInfo(city);
  var extra = cityExtra(city);
  if (tab === 'food') {
    var foods = extra ? extra.foods : [];
    if (!foods.length) return '<p class="hint">暂无收录的美食推荐，可先按“景点”生成行程，到当地再问本地人。</p>';
    return foods.map(function (f) {
      var picked = (planner.pickedFood && planner.pickedFood[city] || []).indexOf(f[0]) > -1;
      return '<div class="spot-row">' + spotPhotoHtml(f[0], city, '美食') + '<div class="spot-info"><b>' + esc(f[0]) + '</b> <span class="tag">美食</span>' +
        '<p>' + esc(f[1]) + (f[2] ? ' · 常去：' + esc(f[2]) : '') + '</p></div>' +
        '<button class="spot-toggle' + (picked ? ' on' : '') + '" data-food="' + esc(city) + '|' + esc(f[0]) + '" type="button">' + (picked ? '✓ 已选' : '＋ 加入') + '</button></div>';
    }).join('');
  }
  if (tab === 'checkin') {
    var cks = extra ? extra.checkins : [];
    if (!cks.length) return '<p class="hint">暂无收录的打卡点，景点 Tab 里也有值得拍照的地方。</p>';
    return cks.map(function (c) {
      var picked = (planner.pickedFood && planner.pickedFood[city] || []).indexOf(c[0]) > -1;
      return '<div class="spot-row">' + spotPhotoHtml(c[0], city, '景点') + '<div class="spot-info"><b>' + esc(c[0]) + '</b> <span class="tag">打卡</span>' +
        '<p>' + esc(c[1]) + '</p></div>' +
        '<button class="spot-toggle' + (picked ? ' on' : '') + '" data-food="' + esc(city) + '|' + esc(c[0]) + '" type="button">' + (picked ? '✓ 已选' : '＋ 加入') + '</button></div>';
    }).join('');
  }
  var spots = info ? info.spots : genericSpots(city);
  var picked = planner.picked[city];
  return spots.map(function (sp) {
    var on = !picked || picked.indexOf(sp[0]) > -1;
    var wished = isWishlisted(city, sp[0]);
    return '<div class="spot-row">' + spotPhotoHtml(sp[0], city, sp[3]) +
      '<div class="spot-info"><b class="spot-name" data-spotdetail="' + esc(city) + '|' + esc(sp[0]) + '">' + esc(sp[0]) + '</b> <span class="tag">' + esc(sp[3]) + '</span>' +
      '<p>' + esc(sp[5]) + ' · 建议游玩约' + sp[4] + '小时</p>' + spotRatingHtml(sp[0], city) + '</div>' +
      '<button class="wish-btn' + (wished ? ' on' : '') + '" data-wish="' + esc(city) + '|' + esc(sp[0]) + '" type="button">' + (wished ? '❤️' : '🤍') + '</button>' +
      '<button class="spot-toggle' + (on ? ' on' : '') + '" data-city="' + esc(city) + '" data-spot="' + esc(sp[0]) + '" type="button">' + (on ? '✓ 已选' : '＋ 加入') + '</button></div>';
  }).join('');
}
function togglePlannerFood(city, name) {
  planner.pickedFood = planner.pickedFood || {};
  var arr = planner.pickedFood[city] || (planner.pickedFood[city] = []);
  var i = arr.indexOf(name);
  if (i > -1) arr.splice(i, 1); else arr.push(name);
  renderPlanner();
}
/* 城市攻略卡片：打卡 / 美食 / 住宿 / 交通 / 逐日骨架 / 最佳季节 */
function cityGuideHtml(city) {
  var extra = cityExtra(city);
  var info = cityInfo(city);
  if (!extra) {
    var parent = (info && info.parent) ? '（所属地市：' + esc(info.parent) + '）' : '';
    return '<div class="guide-body"><p class="hint">「' + esc(city) + '」' + parent + '暂无手写攻略，以下是通用推荐骨架：先逛老街、看博物馆、吃当地美食街，晚上逛夜市。建议出发前再查一下当地最新开放信息。</p></div>';
  }
  var foods = extra.foods.map(function (f) { return '<li><b>' + esc(f[0]) + '</b>：' + esc(f[1]) + (f[2] ? '（' + esc(f[2]) + '）' : '') + '</li>'; }).join('');
  var cks = extra.checkins.map(function (c) { return '<li><b>' + esc(c[0]) + '</b>：' + esc(c[1]) + '</li>'; }).join('');
  var stay = extra.stay.map(function (s) { return '<li><b>' + esc(s[0]) + '</b>：' + esc(s[1]) + '</li>'; }).join('');
  var guide = extra.guide.map(function (g) { return '<li>' + esc(g) + '</li>'; }).join('');
  return '<div class="guide-body">' +
    '<p class="guide-intro">' + esc(extra.intro) + '</p>' +
    '<p class="guide-season">📅 最佳季节：' + esc(extra.season) + '</p>' +
    '<h5>📸 打卡地</h5><ul>' + cks + '</ul>' +
    '<h5>🍜 必吃美食</h5><ul>' + foods + '</ul>' +
    '<h5>🏨 住宿建议</h5><ul>' + stay + '</ul>' +
    hotelRecommendHtml(city) +
    '<h5>🚗 交通</h5><p>' + esc(extra.transport) + '</p>' +
    '<h5>🗺️ 逐日攻略</h5><ul>' + guide + '</ul>' +
    '<p class="hint">攻略为本地整理的基础信息，门票与开放时间以现场为准，临行前请复核。</p></div>';
}
/* ---------- v1.3.2：景点联网查询（本地无详情时自动查；免 key 免费源） ---------- */
/* 回退链：Nominatim（地名/地址/类型）与中文维基百科摘要（简介）并行查，各 8 秒超时；
   任一成功即展示并标注来源，全部失败显示重试入口，绝不空白。
   结果缓存到独立 localStorage key（gooh-travel-spot-online-v1），不碰行程数据 gooh-travel-v1；
   查不到开放时间/票价时写“未查询到”，不编造。 */
var SPOT_ONLINE_LS_KEY = 'gooh-travel-spot-online-v1';
var SPOT_ONLINE_MAX = 100;
var spotDetailSeq = 0;
function spotOnlineCacheKey(city, spot) { return city + '|' + spot; }
function spotOnlineCacheRead() {
  try { var raw = localStorage.getItem(SPOT_ONLINE_LS_KEY); var d = raw ? JSON.parse(raw) : null; return (d && typeof d === 'object') ? d : {}; }
  catch (e) { return {}; }
}
function spotOnlineCacheGet(city, spot) { return spotOnlineCacheRead()[spotOnlineCacheKey(city, spot)] || null; }
function spotOnlineCachePut(city, spot, val) {
  try {
    var c = spotOnlineCacheRead();
    c[spotOnlineCacheKey(city, spot)] = val;
    var keys = Object.keys(c);
    if (keys.length > SPOT_ONLINE_MAX) {
      keys.sort(function (a, b) { return (c[a].cachedAt || 0) - (c[b].cachedAt || 0); });
      for (var i = 0; i < keys.length - SPOT_ONLINE_MAX; i++) delete c[keys[i]];
    }
    localStorage.setItem(SPOT_ONLINE_LS_KEY, JSON.stringify(c));
  } catch (e) { /* 缓存失败不影响展示 */ }
}
function fetchJsonTimeout(url, ms) {
  if (typeof fetch !== 'function') return Promise.reject(new Error('no fetch'));
  var timeoutId;
  var timeoutP = new Promise(function (_, reject) { timeoutId = setTimeout(function () { reject(new Error('timeout')); }, ms || 8000); });
  var p;
  try { p = fetch(url).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); }); }
  catch (e) { p = Promise.reject(e); }
  return Promise.race([p, timeoutP]).then(function (v) { clearTimeout(timeoutId); return v; }, function (e) { clearTimeout(timeoutId); throw e; });
}
var SPOT_TYPE_ZH = { historic: '历史遗迹', tourism: '旅游景点', leisure: '休闲场所', natural: '自然景观', water: '水域', pedestrian: '步行街', building: '建筑', amenity: '公共设施', place: '地点', boundary: '区域', shop: '商铺', highway: '道路', peak: '山峰', island: '岛屿', park: '公园', museum: '博物馆', temple: '寺庙', garden: '园林' };
function fetchSpotOnline(city, spotName) {
  var q = encodeURIComponent((city ? city + ' ' : '') + spotName);
  var nomP = fetchJsonTimeout('https://nominatim.openstreetmap.org/search?q=' + q + '&format=json&addressdetails=1&accept-language=zh-CN&limit=1', 8000)
    .then(function (arr) {
      var r = (arr && arr[0]) || null;
      if (!r) return null;
      return { address: r.display_name || '', type: r.type || r.class || '', lat: r.lat, lon: r.lon };
    }).catch(function () { return null; });
  var wikiP = fetchJsonTimeout('https://zh.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(spotName), 8000)
    .then(function (j) {
      if (!j || j.type === 'disambiguation' || !j.extract) return null;
      return { intro: String(j.extract).slice(0, 400), title: j.title || spotName };
    }).catch(function () { return null; });
  return Promise.all([nomP, wikiP]).then(function (parts) {
    var nom = parts[0], wiki = parts[1];
    if (!nom && !wiki) return null;
    var sources = [];
    if (wiki) sources.push('维基百科');
    if (nom) sources.push('OpenStreetMap');
    return { intro: wiki ? wiki.intro : '', address: nom ? nom.address : '', type: nom ? (SPOT_TYPE_ZH[nom.type] || nom.type) : '', source: sources.join(' / '), cachedAt: Date.now() };
  });
}
function spotOnlineHtml(res) {
  return '<div class="sd-rows">' +
    '<div class="sd-row"><b>📖 简介</b><p>' + (res.intro ? esc(res.intro) : '未查询到简介，可参考以下位置信息。') + '</p></div>' +
    '<div class="sd-row"><b>📍 地址 / 位置</b><p>' + (res.address ? esc(res.address) : '未查询到') + '</p></div>' +
    (res.type ? '<div class="sd-row"><b>🏷️ 类型</b><p>' + esc(res.type) + '</p></div>' : '') +
    '<div class="sd-row"><b>🕐 开放时间与最晚入园</b><p>未查询到</p></div>' +
    '<div class="sd-row"><b>🎫 门票参考</b><p>未查询到</p></div></div>' +
    '<p class="sd-src">来源：' + esc(res.source) + '（联网查询结果，仅供参考）</p>' +
    '<p class="hint">开放时间与门票未查询到，临行前请以现场与官方渠道为准。</p>';
}
function spotLoadingHtml() {
  return '<div class="sd-loading">正在联网查询…</div>' +
    '<p class="hint">本地暂无该地点详情，正在为你联网查询（维基百科 / OpenStreetMap），稍等片刻。</p>';
}
function spotFailedHtml() {
  return '<div class="sd-rows"><div class="sd-row"><b>📡 暂时查不到</b><p>网络查询失败，已为你保留入口，可点重试。</p></div></div>' +
    '<p class="hint">可能原因：网络不通，或该地点在查询源中暂无记录。重试仍失败时，请以现场公告为准。</p>' +
    '<div class="btn-row"><button class="btn block" id="btn-spot-retry" type="button">🔄 重新查询</button></div>';
}
function spotButtonsHtml(city, spotName) {
  return '<div class="btn-row"><button class="btn ghost small" id="btn-spot-nav" type="button">🧭 导航</button>' +
    '<button class="btn ghost small" id="btn-spot-wish" type="button">' + (isWishlisted(city, spotName) ? '❤️ 已收藏' : '🤍 想去') + '</button></div>';
}
function wireSpotButtons(city, spotName, sp) {
  var navBtn = $('btn-spot-nav');
  if (navBtn) navBtn.addEventListener('click', function () {
    var lat = sp ? sp[1] : null, lng = sp ? sp[2] : null;
    if ((!lat || !lng)) { var ci = cityInfo(city); if (ci) { lat = ci.lat; lng = ci.lng; } }
    openNavSheet(spotName, lat, lng);
  });
  var wishBtn = $('btn-spot-wish');
  if (wishBtn) wishBtn.addEventListener('click', function () {
    toggleWishlist(city, spotName);
    wishBtn.textContent = isWishlisted(city, spotName) ? '❤️ 已收藏' : '🤍 想去';
  });
}
function spotDescHtml(sp, city, spotName) {
  var name = spotName || (sp ? sp[0] : '');
  /* v1.3.5：联网现搜点进来的 POI 有高德实时照片/评分，优先用它；否则用内置照片与批量评分 */
  var poi = (state.lastAmapPoi && state.lastAmapPoi.name === name) ? state.lastAmapPoi : null;
  var photo;
  if (poi && poi.photo) {
    photo = '<div class="spot-thumb lg">' + spotImgTag(poi.photos && poi.photos.length ? poi.photos : [poi.photo], name, '图：高德地图') + '</div>';
  } else {
    photo = spotPhotoHtml(name, city, sp ? sp[3] : '景点', 'lg');
  }
  var ratingRow = '<div class="sd-rating">' + spotRatingHtml(name, city, poi ? poi.rating : null) + '</div>';
  return photo + ratingRow + (sp ? '<p class="sd-desc">' + esc(sp[5]) + ' · 建议游玩约' + sp[4] + '小时</p>' : '');
}
/* 地点详情弹层：开放时间与最晚入园 / 预约须知 / 避坑提醒 / 最佳游览时间
   v1.3.5：poi 可选——联网现搜点进来时带高德 POI（实时评分/照片），详情页优先展示它；
   点评区（我的点评）统一跟在正文后面，五条渲染路径都经 setSpotDetailBody 接入。 */
function openSpotDetail(city, spotName, poi) {
  state.lastSpotDetail = { city: city, spot: spotName }; /* 照片数据到货后可刷新本弹层 */
  state.lastAmapPoi = (poi && poi.name === spotName) ? poi : null;
  var d = spotDetail(city, spotName);
  var info = cityInfo(city);
  var sp = info ? info.spots.filter(function (x) { return x[0] === spotName; })[0] : null;
  var title = esc(spotName) + ' · ' + esc(city);
  var mySeq = ++spotDetailSeq;
  $('spot-detail-title').textContent = title;
  if (d) {
    var body = '<div class="sd-rows">' +
      '<div class="sd-row"><b>🕐 开放时间与最晚入园</b><p>' + esc(d.open) + '</p></div>' +
      '<div class="sd-row"><b>🎫 门票参考</b><p>' + esc(d.ticket) + '（非实时票价）</p></div>' +
      '<div class="sd-row"><b>📝 预约须知</b><p>' + esc(d.book) + '</p></div>' +
      '<div class="sd-row"><b>⚠️ 避坑提醒</b><p>' + esc(d.pitfall) + '</p></div>' +
      '<div class="sd-row"><b>🌅 最佳游览时间</b><p>' + esc(d.best) + '</p></div>' +
      (d.photo ? '<div class="sd-row"><b>📸 拍照打卡点</b><p>' + esc(d.photo) + '</p></div>' : '') +
      (d.guide ? '<div class="sd-row"><b>💡 小攻略</b><p>' + esc(d.guide) + '</p></div>' : '') +
      '</div>' +
      '<p class="hint">信息核验日期：2026-12-07。门票与开放时间可能调整，临行前请复核。</p>';
    setSpotDetailBody(spotDescHtml(sp, city, spotName) + body + spotButtonsHtml(city, spotName), city, spotName);
    wireSpotButtons(city, spotName, sp);
    openSheet('sheet-spot');
    return;
  }
  /* 本地无详情：先看缓存，命中直接展示；否则先显示“正在联网查询…”，再自动联网查 */
  var cached = spotOnlineCacheGet(city, spotName);
  if (cached) {
    setSpotDetailBody(spotDescHtml(sp, city, spotName) + spotOnlineHtml(cached) + spotButtonsHtml(city, spotName), city, spotName);
    wireSpotButtons(city, spotName, sp);
    openSheet('sheet-spot');
    return;
  }
  setSpotDetailBody(spotDescHtml(sp, city, spotName) + spotLoadingHtml() + spotButtonsHtml(city, spotName), city, spotName);
  wireSpotButtons(city, spotName, sp);
  openSheet('sheet-spot');
  function renderFailed() {
    setSpotDetailBody(spotDescHtml(sp, city, spotName) + spotFailedHtml() + spotButtonsHtml(city, spotName), city, spotName);
    wireSpotButtons(city, spotName, sp);
    var retryBtn = $('btn-spot-retry');
    if (retryBtn) retryBtn.addEventListener('click', function () { openSpotDetail(city, spotName); });
  }
  return fetchSpotOnline(city, spotName).then(function (res) {
    if (mySeq !== spotDetailSeq) return null;
    if (!$('sheet-spot') || !$('sheet-spot').classList.contains('open')) return null;
    if (!res) { renderFailed(); return null; }
    spotOnlineCachePut(city, spotName, res);
    setSpotDetailBody(spotDescHtml(sp, city, spotName) + spotOnlineHtml(res) + spotButtonsHtml(city, spotName), city, spotName);
    wireSpotButtons(city, spotName, sp);
    return res;
  }).catch(function () {
    if (mySeq !== spotDetailSeq) return null;
    if (!$('sheet-spot') || !$('sheet-spot').classList.contains('open')) return null;
    renderFailed();
    return null;
  });
}
/* ---------- v1.3.5：我的点评（只存本机 localStorage，不上传、不与高德评分混淆） ---------- */
var SPOT_REVIEW_LS_KEY = 'gooh-travel-spot-reviews-v1';
var reviewDraftStars = 0; /* 写点评表单当前选中的星级 */
function spotReviewKey(city, spot) { return (city || '') + '|' + (spot || ''); }
function spotReviewsRead() {
  try { var raw = localStorage.getItem(SPOT_REVIEW_LS_KEY); var d = raw ? JSON.parse(raw) : null; return (d && typeof d === 'object') ? d : {}; }
  catch (e) { return {}; }
}
function spotReviewGet(city, spot) { return spotReviewsRead()[spotReviewKey(city, spot)] || null; }
function spotReviewSave(city, spot, review) {
  try {
    var all = spotReviewsRead();
    all[spotReviewKey(city, spot)] = review;
    localStorage.setItem(SPOT_REVIEW_LS_KEY, JSON.stringify(all));
    return true;
  } catch (e) { return false; }
}
function spotReviewDelete(city, spot) {
  try {
    var all = spotReviewsRead();
    delete all[spotReviewKey(city, spot)];
    localStorage.setItem(SPOT_REVIEW_LS_KEY, JSON.stringify(all));
    return true;
  } catch (e) { return false; }
}
function spotReviewStarsText(n) {
  var s = '';
  for (var i = 1; i <= 5; i++) s += (i <= n) ? '★' : '☆';
  return s;
}
/* 详情弹层正文统一出口：正文 + 点评区，并接好点评按钮。所有渲染路径都走这里，
   点评区在“正在联网查询 / 查询失败”时也照常可用。 */
function setSpotDetailBody(mainHtml, city, spotName) {
  $('spot-detail-body').innerHTML = mainHtml + spotReviewsHtml(city, spotName);
  wireSpotReviews(city, spotName);
}
function spotReviewsHtml(city, spot) {
  var r = spotReviewGet(city, spot);
  var inner;
  if (r) {
    inner = '<div class="my-review"><div class="my-review-head"><b>我的点评</b>' +
      '<span class="review-stars-text">' + spotReviewStarsText(r.stars || 0) + '</span>' +
      '<span class="review-date">' + esc(r.date || '') + '</span></div>' +
      '<p>' + esc(r.text || '') + '</p>' +
      '<div class="btn-row"><button class="btn ghost small" id="btn-review-edit" type="button">✏️ 编辑</button>' +
      '<button class="btn ghost small" id="btn-review-del" type="button">🗑️ 删除</button></div></div>';
  } else {
    inner = '<p class="hint">还没有点评，写第一条</p>' +
      '<div class="btn-row"><button class="btn ghost small" id="btn-review-new" type="button">✍️ 写点评</button></div>';
  }
  return '<div class="review-sec"><h4>💬 我的点评</h4>' + inner +
    '<div id="review-form" style="display:none">' +
    '<div class="review-stars" id="review-stars">' +
    [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" data-star="' + n + '" aria-label="' + n + '星">☆</button>'; }).join('') +
    '</div>' +
    '<textarea id="review-text" rows="3" maxlength="500" placeholder="写下你的感受…（最多 500 字）"></textarea>' +
    '<div class="btn-row"><button class="btn ghost small" id="btn-review-cancel" type="button">取消</button>' +
    '<button class="btn small" id="btn-review-submit" type="button">提交点评</button></div></div>' +
    '<p class="hint">点评只保存在本机，换手机不会同步。</p></div>';
}
function reviewFormSetStars(n) {
  reviewDraftStars = n;
  var box = $('review-stars');
  if (!box) return;
  box.querySelectorAll('[data-star]').forEach(function (b) {
    var v = +b.getAttribute('data-star');
    b.textContent = (v <= n) ? '★' : '☆';
    b.classList.toggle('on', v <= n);
  });
}
function refreshSpotReviews(city, spot) {
  var sec = document.querySelector('#spot-detail-body .review-sec');
  if (!sec) return;
  var tmp = document.createElement('div');
  tmp.innerHTML = spotReviewsHtml(city, spot);
  var fresh = tmp.firstChild;
  if (fresh) sec.parentNode.replaceChild(fresh, sec);
  wireSpotReviews(city, spot);
}
function wireSpotReviews(city, spot) {
  var form = $('review-form');
  function openForm(editing) {
    var r = editing ? spotReviewGet(city, spot) : null;
    if (!form) return;
    form.style.display = '';
    reviewFormSetStars(r ? (r.stars || 0) : 0);
    var ta = $('review-text');
    if (ta) ta.value = r ? (r.text || '') : '';
    if (ta) { try { ta.focus(); } catch (e) {} }
  }
  var btnNew = $('btn-review-new');
  if (btnNew) btnNew.addEventListener('click', function () { openForm(false); });
  var btnEdit = $('btn-review-edit');
  if (btnEdit) btnEdit.addEventListener('click', function () { openForm(true); });
  var btnDel = $('btn-review-del');
  if (btnDel) btnDel.addEventListener('click', function () {
    if (typeof confirm === 'function' && !confirm('确定删除这条点评吗？')) return;
    spotReviewDelete(city, spot);
    refreshSpotReviews(city, spot);
    toast('点评已删除');
  });
  var btnCancel = $('btn-review-cancel');
  if (btnCancel) btnCancel.addEventListener('click', function () { if (form) form.style.display = 'none'; });
  var starsBox = $('review-stars');
  if (starsBox) starsBox.querySelectorAll('[data-star]').forEach(function (b) {
    b.addEventListener('click', function () { reviewFormSetStars(+b.getAttribute('data-star')); });
  });
  var btnSubmit = $('btn-review-submit');
  if (btnSubmit) btnSubmit.addEventListener('click', function () {
    var text = ($('review-text') ? $('review-text').value : '').trim();
    if (!reviewDraftStars) { toast('请先点星星打分（1–5 星）'); return; }
    if (!text) { toast('请写一点文字再提交'); return; }
    var ok = spotReviewSave(city, spot, { stars: reviewDraftStars, text: text, date: fmtDate(new Date()) });
    if (!ok) { toast('保存失败，可能是存储空间不足'); return; }
    refreshSpotReviews(city, spot);
    toast('点评已保存（仅保存在本机）');
  });
}

/* ---------- v1.3.5：高德联网现搜景点（restapi.amap.com/v3/place/text，CORS 允许直接调） ----------
   Key 只从本机读，绝不写进代码与仓库：优先读用户在设置页填写后存入
   localStorage 的 Key；其次读 www/config.js 的 APP_CONFIG.AMAP_WEB_KEY
   （后备空值，仅兼容旧版本手工填入的情况）。无 Key 时不发起请求，
   界面提示去设置页填写并回落到内置景点。搜索结果只渲染、不写入任何内置数据文件。 */
var AMAP_PLACE_TEXT_URL = 'https://restapi.amap.com/v3/place/text';
var AMAP_SEARCH_OFFSET = 25; /* 每页 25 条 */
var AMAP_KEY_LS_KEY = 'gooh-travel-amap-key';
function getStoredAmapKey() {
  try { return (localStorage.getItem(AMAP_KEY_LS_KEY) || '').trim(); } catch (e) { return ''; }
}
function setStoredAmapKey(k) {
  try { localStorage.setItem(AMAP_KEY_LS_KEY, k); } catch (e) {}
}
function clearStoredAmapKey() {
  try { localStorage.removeItem(AMAP_KEY_LS_KEY); } catch (e) {}
}
/* 掩码显示：只露首尾各 4 位，中间省略，完整 Key 永不回显 */
function maskAmapKey(k) {
  k = String(k || '');
  if (k.length <= 8) return k.slice(0, 2) + '…' + k.slice(-2);
  return k.slice(0, 4) + '…' + k.slice(-4);
}
function amapWebKey() {
  try {
    var stored = getStoredAmapKey();
    if (stored) return stored;
    var c = (typeof APP_CONFIG !== 'undefined' && APP_CONFIG) || null;
    var k = c ? String(c.AMAP_WEB_KEY || '').trim() : '';
    if (!k || k === 'PASTE_YOUR_AMAP_WEB_KEY_HERE') return '';
    return k;
  } catch (e) { return ''; }
}
/* 设置页：刷新 Key 状态行（已填显示掩码，未填显示“未填写”）；保存后清空输入框，不留明文 */
function renderAmapKeySettings() {
  var status = $('amap-key-status'), input = $('amap-key-input');
  if (!status) return;
  var k = getStoredAmapKey();
  status.textContent = k ? ('已填写（' + maskAmapKey(k) + '），联网搜索可用') : '未填写';
  if (input && k) input.value = '';
}
function saveAmapKeyFromSettings() {
  var input = $('amap-key-input');
  var k = input ? (input.value || '').trim() : '';
  if (!k) { toast('请先粘贴高德 Web 服务 Key'); return; }
  setStoredAmapKey(k);
  renderAmapKeySettings();
  toast('高德 Key 已保存到本机');
}
function gotoAmapKeySettings() {
  showView('view-trips');
  renderTrips();
  renderAmapKeySettings();
  var card = $('settings-card');
  if (card) { try { window.scrollTo(0, card.offsetTop || 0); } catch (e) {} }
  var input = $('amap-key-input');
  if (input) { try { input.focus(); } catch (e) {} }
}
function fetchJsonRetry(url, ms, retries) {
  return fetchJsonTimeout(url, ms).catch(function (e) {
    if (retries > 0) return fetchJsonRetry(url, ms, retries - 1);
    throw e;
  });
}
var spotSearchState = { q: '', city: '', page: 1, count: 0, loading: false, lastReqAt: 0, results: [] };
function amapSearchSpots(keyword, city, page) {
  var key = amapWebKey();
  if (!key) return Promise.reject(new Error('no-key'));
  var params = 'key=' + encodeURIComponent(key) +
    '&keywords=' + encodeURIComponent(keyword) +
    '&types=110000' +
    '&city=' + encodeURIComponent(city || '') +
    '&extensions=all&offset=' + AMAP_SEARCH_OFFSET + '&page=' + (page || 1) + '&output=json';
  return fetchJsonRetry(AMAP_PLACE_TEXT_URL + '?' + params, 8000, 2).then(function (j) {
    if (!j || j.status !== '1') throw new Error('amap ' + (j ? (j.infocode || j.info || 'unknown') : 'empty'));
    return { count: +(j.count || 0), pois: parseAmapPois(j) };
  });
}
function parseAmapPois(j) {
  var pois = (j && j.pois) || [];
  return pois.map(function (p) {
    var loc = String(p.location || '').split(',');
    /* v1.3.6：联网现搜直接用 POI 自带 photos（高德实拍，最多 2 张，http 统一升 https，
       与内置取图链同一套 fallback 逻辑）；photo 保留首张以兼容旧调用方 */
    var photos = (p.photos || []).map(function (ph) {
      return String((ph && ph.url) || '').replace(/^http:\/\/store\.is\.autonavi\.com/, 'https://store.is.autonavi.com');
    }).filter(function (u) { return !!u; }).slice(0, 2);
    var photo = photos[0] || '';
    var rating = (p.biz_ext && p.biz_ext.rating) || '';
    return {
      id: p.id || '', name: p.name || '', type: p.type || '', address: p.address || '',
      city: p.cityname || '', adname: p.adname || '',
      lat: (loc[0] && loc[1]) ? +loc[1] : null, lng: (loc[0] && loc[1]) ? +loc[0] : null,
      photo: photo, photos: photos, rating: rating, tel: p.tel || ''
    };
  }).filter(function (p) { return !!p.name; });
}
/* 搜索框联动的城市范围下拉：全国 + 已选城市；城市列表变化时才重建选项，不丢用户已选值 */
var spotSearchScopeKey = null;
function renderSpotSearchScope() {
  var sel = $('pl-spot-city');
  if (!sel || !planner) return;
  var names = planner.cities.map(function (c) { return c.name; });
  var key = names.join('|');
  if (key === spotSearchScopeKey) return;
  spotSearchScopeKey = key;
  var cur = sel.value || '';
  sel.innerHTML = '<option value="">全国</option>' + names.map(function (n) {
    return '<option value="' + esc(n) + '"' + (cur === n ? ' selected' : '') + '>' + esc(n) + '</option>';
  }).join('');
  if (cur && names.indexOf(cur) === -1) sel.value = '';
}
/* 每城卡片上的“🔍 联网搜”：把范围切到该城并聚焦搜索框 */
function focusSpotSearch(city) {
  var sel = $('pl-spot-city'), inp = $('pl-spot-search');
  renderSpotSearchScope();
  if (sel) sel.value = city || '';
  spotSearchState.city = city || '';
  if (inp) {
    try { inp.focus(); inp.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
    if (inp.value.trim()) runSpotSearch(1);
  }
}
function runSpotSearch(page) {
  var box = $('pl-spot-results');
  if (!box) return;
  var q = ($('pl-spot-search').value || '').trim();
  var city = $('pl-spot-city') ? ($('pl-spot-city').value || '') : '';
  spotSearchState.q = q; spotSearchState.city = city;
  if (!q) {
    spotSearchState.results = []; spotSearchState.count = 0; spotSearchState.page = 1;
    box.innerHTML = '<p class="hint">输入关键词联网搜索景点；留空时显示内置推荐。</p>';
    return;
  }
  /* 节流：两次请求至少间隔 400ms（输入框本身还有 450ms 防抖） */
  var now = Date.now();
  if (spotSearchState.loading || now - spotSearchState.lastReqAt < 400) return;
  spotSearchState.loading = true; spotSearchState.lastReqAt = now;
  var pg = page || 1;
  if (pg === 1) box.innerHTML = '<p class="hint">正在联网搜索「' + esc(q) + '」…</p>';
  /* 无网络：直接回落内置，不发请求 */
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    spotSearchState.loading = false;
    box.innerHTML = '<p class="hint">📡 当前无网络，已回落到内置景点（离线可用）。</p>';
    renderLocalSpotFallback(q, city, box);
    return;
  }
  if (!amapWebKey()) {
    spotSearchState.loading = false;
    box.innerHTML = '<p class="hint">⚠️ 未填写高德 Key，内置景点仍可正常使用，去设置页填写后可联网搜索。</p><div class="btn-row"><button class="btn ghost small" id="btn-goto-amap-settings" type="button">去设置页填写 Key</button></div>';
    renderLocalSpotFallback(q, city, box);
    var goBtn = $('btn-goto-amap-settings');
    if (goBtn) goBtn.addEventListener('click', gotoAmapKeySettings);
    return;
  }
  amapSearchSpots(q, city, pg).then(function (res) {
    spotSearchState.loading = false;
    spotSearchState.page = pg; spotSearchState.count = res.count;
    if (pg === 1) spotSearchState.results = res.pois; else spotSearchState.results = spotSearchState.results.concat(res.pois);
    renderSpotSearchResults(box);
  }).catch(function (err) {
    spotSearchState.loading = false;
    box.innerHTML = '<p class="hint">📡 联网搜索失败（' + esc(err && err.message ? err.message : '网络异常') + '），已回落到内置景点。</p>';
    renderLocalSpotFallback(q, city, box);
  });
}
function spotSearchResultRow(p) {
  var thumb;
  if (p.photo) {
    thumb = '<div class="spot-thumb">' + spotImgTag(p.photos && p.photos.length ? p.photos : [p.photo], p.name, '图：高德实拍') + '</div>';
  } else {
    thumb = '<div class="spot-thumb ph" data-spotname="' + esc(p.name) + '" data-spotcity="' + esc(p.city || '') + '" data-spotcat="景点"><span class="spot-ph-emoji">🏞️</span><span class="spot-ph-text">暂无照片</span></div>';
  }
  return '<div class="spot-row">' + thumb +
    '<div class="spot-info"><b class="spot-name" data-amapdetail="' + esc(p.city || '') + '|' + esc(p.name) + '">' + esc(p.name) + '</b> <span class="tag">' + esc(p.type ? p.type.split(';').pop() : '景点') + '</span>' +
    '<p>' + esc(p.address || p.adname || '') + '</p>' + spotRatingHtml(p.name, p.city, p.rating || null) + '</div></div>';
}
function renderSpotSearchResults(box) {
  var list = spotSearchState.results;
  var html = '<p class="hint">联网找到 ' + spotSearchState.count + ' 条，已显示 ' + list.length + ' 条（来源：高德地图）</p>';
  if (!list.length) {
    html += '<p class="hint">没有找到相关景点，换个关键词试试，或看看下面的内置景点。</p>';
    box.innerHTML = html;
    return;
  }
  html += '<div class="spot-search-results">' + list.map(spotSearchResultRow).join('') + '</div>';
  if (spotSearchState.count > list.length) {
    html += '<div class="btn-row"><button class="btn ghost block" id="btn-spot-more" type="button">加载更多（还剩 ' + (spotSearchState.count - list.length) + ' 条）</button></div>';
  }
  box.innerHTML = html;
  wireSpotSearchResults(box);
}
function wireSpotSearchResults(box) {
  box.querySelectorAll('[data-amapdetail]').forEach(function (b) {
    b.addEventListener('click', function () {
      var parts = b.getAttribute('data-amapdetail').split('|');
      var city = parts[0], name = parts.slice(1).join('|');
      var poi = null;
      spotSearchState.results.forEach(function (p) { if (p.name === name && (!city || p.city === city)) poi = p; });
      openSpotDetail(city || spotSearchState.city, name, poi);
    });
  });
  var more = $('btn-spot-more');
  if (more) more.addEventListener('click', function () { runSpotSearch(spotSearchState.page + 1); });
}
/* 断网 / 未配 Key / 搜索失败时的回落：内置 376 条坐标库 + 城市库景点按关键词匹配，只读不写 */
function renderLocalSpotFallback(q, city, box) {
  ensureSpotData();
  function doRender() {
    var found = [];
    var seen = {};
    function push(name, c) {
      if (!name || seen[name + '|' + c]) return;
      if (name.indexOf(q) === -1 && q.indexOf(name) === -1) return;
      if (city && c && c !== city) return;
      seen[name + '|' + c] = true;
      found.push({ name: name, city: c || '', type: '景点', address: '', photo: '', rating: '' });
    }
    if (spotCoordsData) Object.keys(spotCoordsData).forEach(function (n) { push(n, spotCoordsData[n].city || ''); });
    if (city) {
      var info = cityInfo(city);
      (info && info.spots || []).forEach(function (sp) { push(sp[0], city); });
    } else {
      (planner ? planner.cities : []).forEach(function (c) {
        var inf = cityInfo(c.name);
        (inf && inf.spots || []).forEach(function (sp) { push(sp[0], c.name); });
      });
    }
    found = found.slice(0, AMAP_SEARCH_OFFSET);
    if (!found.length) {
      box.innerHTML += '<p class="hint">内置景点里也没有「' + esc(q) + '」的相关结果，换个关键词试试。</p>';
      return;
    }
    box.innerHTML += '<p class="hint">内置景点匹配 ' + found.length + ' 条：</p><div class="spot-search-results">' +
      found.map(function (p) {
        return '<div class="spot-row">' + spotPhotoHtml(p.name, p.city, '景点') +
          '<div class="spot-info"><b class="spot-name" data-spotdetail="' + esc(p.city) + '|' + esc(p.name) + '">' + esc(p.name) + '</b> <span class="tag">内置</span>' +
          '<p>' + esc(p.city || '') + '</p>' + spotRatingHtml(p.name, p.city) + '</div></div>';
      }).join('') + '</div>';
    box.querySelectorAll('[data-spotdetail]').forEach(function (b) {
      b.addEventListener('click', function () {
        var parts = b.getAttribute('data-spotdetail').split('|');
        openSpotDetail(parts[0], parts.slice(1).join('|'));
      });
    });
  }
  if (spotDataLoaded) doRender();
  else loadSpotData().then(doRender).catch(doRender);
}
/* 当日一句话概览：主题 + 核心点 + 首末时间（RESEARCH 结论 2） */
function dayOverviewHtml(stops) {
  if (!stops.length) return '';
  var names = stops.filter(function (s) { return !s.seg; }).map(function (s) { return s.place; });
  var core = names.slice(0, 3).join('、');
  var first = stops[0].time || '', last = stops[stops.length - 1].time || '';
  var segs = stops.filter(function (s) { return s.seg; }).length;
  return '<div class="day-overview">☀️ 本日 ' + stops.length + ' 个安排' +
    (core ? ' · 核心：' + esc(core) + (names.length > 3 ? ' 等' : '') : '') +
    (first ? ' · ' + esc(first) + ' 出发' : '') + (last ? '，约 ' + esc(last) + ' 结束' : '') +
    (segs ? ' · 含 ' + segs + ' 段城际交通' : '') + '</div>';
}
/* ---------- AI 问答：先提问再生成（本地智能推荐引擎，不调用在线大模型） ---------- */
var AI_QUIZ = { people: 2, budget: 'comfort', pace: 'normal', pref: 'all' };
var BUDGET_TIERS = {
  'economy': { label: '经济', perDay: 300 },
  'comfort': { label: '舒适', perDay: 500 },
  'luxury': { label: '宽裕', perDay: 800 }
};
function openAiQuiz() {
  var t = getTrip(state.tripId); if (!t) return;
  AI_QUIZ.people = t.people || 2;
  document.querySelectorAll('#sheet-quiz [data-q="people"]').forEach(function (b) {
    b.classList.toggle('on', +b.getAttribute('data-v') === AI_QUIZ.people);
  });
  document.querySelectorAll('#sheet-quiz [data-q="budget"]').forEach(function (b) {
    b.classList.toggle('on', b.getAttribute('data-v') === AI_QUIZ.budget);
  });
  document.querySelectorAll('#sheet-quiz [data-q="pace"]').forEach(function (b) {
    b.classList.toggle('on', b.getAttribute('data-v') === AI_QUIZ.pace);
  });
  document.querySelectorAll('#sheet-quiz [data-q="pref"]').forEach(function (b) {
    b.classList.toggle('on', b.getAttribute('data-v') === (AI_QUIZ.pref || 'all'));
  });
  $('quiz-days').textContent = '本次行程共 ' + tripDays(t) + ' 天 · ' + esc(tripDest(t));
  openSheet('sheet-quiz');
}
function submitAiQuiz() {
  closeSheet('sheet-quiz');
  var t = getTrip(state.tripId); if (!t) return;
  t.people = AI_QUIZ.people;
  saveStore();
  aiGenerate({ pace: AI_QUIZ.pace, pref: AI_QUIZ.pref || $('ai-pref').value });
  state.aiResult = buildAiResult(t);
  state.tab = 'tools';
  renderDetail();
  renderAiResult();
}
function buildAiResult(t) {
  var days = dayList(t);
  var tier = BUDGET_TIERS[AI_QUIZ.budget] || BUDGET_TIERS.comfort;
  var people = AI_QUIZ.people, nDays = days.length;
  var base = tier.perDay * people * nDays;
  var cities = tripCityList(t);
  var interCost = 0, legs = [];
  for (var i = 0; i < cities.length - 1; i++) {
    var a = CITY_DB[cities[i].name], b = CITY_DB[cities[i + 1].name];
    var e = (a && b) ? interCityEstimate(a, b) : null;
    if (e) {
      var per = e.mode === '高铁' ? Math.round(e.km * 0.45) : Math.round(e.km * 0.9);
      interCost += per * people;
      legs.push(cities[i].name + ' → ' + cities[i + 1].name + '（' + e.mode + '，约' + money(per) + '/人）');
    }
  }
  var rows = [
    ['住宿', Math.round(base * 0.40), '按人均 ' + money(tier.perDay * 0.40) + '/天估算'],
    ['餐饮', Math.round(base * 0.25), '按人均 ' + money(tier.perDay * 0.25) + '/天估算'],
    ['门票', Math.round(base * 0.15), '重点景点门票参考价合计'],
    ['市内交通', Math.round(base * 0.10), '地铁、打车等'],
    ['城际交通', interCost, legs.length ? legs.join('；') : '单城市，无城际交通'],
    ['其他（购物、应急）', Math.round(base * 0.10), '建议预留']
  ];
  var total = rows.reduce(function (s, r) { return s + r[1]; }, 0);
  var daily = {};
  (t.stops || []).forEach(function (s) {
    (daily[s.date] = daily[s.date] || []).push(s);
  });
  var dailyHtml = days.map(function (d, i) {
    var list = daily[d] || [];
    var names = list.filter(function (s) { return !s.seg; }).map(function (s) { return s.place; }).slice(0, 4).join('、');
    return '<li><b>D' + (i + 1) + ' ' + dayLabel(d) + '</b>：' + (names ? esc(names) : '自由活动') + '</li>';
  }).join('');
  return { tier: tier, people: people, nDays: nDays, rows: rows, total: total, dailyHtml: dailyHtml, dest: tripDest(t) };
}
function renderAiResult() {
  var box = $('ai-result');
  if (!box) return;
  var r = state.aiResult;
  if (!r) { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="ai-result">' +
    '<h3>📋 智能推荐结果 · ' + esc(r.dest) + '</h3>' +
    '<p class="ai-note">本地智能推荐引擎生成（不调用在线大模型），价格为估算，临行前请复核。</p>' +
    '<h4>行程概览</h4><p>' + r.nDays + ' 天 · ' + r.people + ' 人 · ' + esc(r.tier.label) + '预算（约' + money(r.tier.perDay) + '/人/天）· 预计总花费约 <b>' + money(r.total) + '</b>（人均约 ' + money(r.total / Math.max(1, r.people)) + '）</p>' +
    '<h4>每日行程</h4><ul>' + r.dailyHtml + '</ul>' +
    '<h4>预算表</h4><table class="budget-table">' +
    r.rows.map(function (row) { return '<tr><td>' + esc(row[0]) + '</td><td><b>' + money(row[1]) + '</b></td><td>' + esc(row[2]) + '</td></tr>'; }).join('') +
    '<tr class="total"><td>合计</td><td><b>' + money(r.total) + '</b></td><td>人均约 ' + money(r.total / Math.max(1, r.people)) + '</td></tr></table>' +
    '<button class="btn ghost block" id="btn-ai-reshuffle" type="button">🔀 一键重排（按距离重新排序）</button></div>';
  var rb = $('btn-ai-reshuffle');
  if (rb) rb.addEventListener('click', function () {
    var t = getTrip(state.tripId); if (!t) return;
    var names = tripCityList(t).map(function (c) { return c.name; });
    var res = smartSortCities(names, t.origin || '');
    var byName = {};
    (t.cities || []).forEach(function (c) { byName[c.name] = c; });
    t.cities = res.order.map(function (n) { return byName[n] || { name: n, days: null }; });
    saveStore();
    aiGenerate({ pace: AI_QUIZ.pace, pref: $('ai-pref').value });
    state.aiResult = buildAiResult(getTrip(state.tripId));
    state.tab = 'tools'; renderDetail(); renderAiResult();
    toast('已按距离重排并重新生成');
  });
}


/* ---------- v1.3.2：定位（GPS 主路径 + 多级回退；坐标仅用于解析城市名，不保存上传） ----------
   诊断（v1.3.1 为什么定不了位）：
   1) AndroidManifest.xml 只有 INTERNET，没有 ACCESS_FINE/COARSE_LOCATION；@capacitor/geolocation
      插件自带的 AndroidManifest 为空，插件 README 明确要求应用自己声明这两个权限。Android 系统对
      未声明的权限直接静默拒绝，连授权弹框都不会出现，插件 getCurrentPosition 必然失败。
   2) 旧代码失败后只 fallback 到 WebView 的 navigator.geolocation，而 WebView 定位同样受应用定位
      权限管辖，同样失败；且失败后没有任何 IP 回退，只剩一句通用提示。
   3) App 以 https://localhost 提供页面（androidScheme: https），http 源会被混合内容拦截，所以
      IP 与天气回退必须优先用 https 服务。
   回退链：Capacitor GPS（显式检查/申请权限，返回 accuracy 米数）→ 浏览器 navigator.geolocation →
   IP 定位（仅精确到城市，明确标注）→ 手动输入出发城市。每一步失败都有明确提示，绝不静默。 */
var LOC_TIMEOUT_MS = 10000; /* 单次定位超时不超过 10 秒 */
var WX_TIMEOUT_MS = 8000;   /* 每个天气源超时 8 秒 */
function fetchJsonTimeout(url, ms) {
  if (typeof fetch !== 'function') return Promise.reject(new Error('no fetch'));
  var timeoutMs = ms || WX_TIMEOUT_MS;
  return new Promise(function (resolve, reject) {
    var done = false;
    var timer = setTimeout(function () { if (!done) { done = true; reject(new Error('timeout ' + timeoutMs + 'ms')); } }, timeoutMs);
    fetch(url).then(function (r) {
      if (done) return;
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }).then(function (j) { if (!done) { done = true; clearTimeout(timer); resolve(j); } })
      .catch(function (e) { if (!done) { done = true; clearTimeout(timer); reject(e); } });
  });
}
/* 取文本版（中国天气网返回 JSONP/HTML，非 JSON；与 fetchJsonTimeout 同款 8 秒超时）。
   注意：fetch 不能自定 User-Agent / Referer（浏览器禁用的请求头），用 WebView 默认头请求；
   weather.com.cn 无 CORS 头时会被跨域拦截，调用方按失败处理、走下一级，不抛错。 */
function fetchTextTimeout(url, ms) {
  if (typeof fetch !== 'function') return Promise.reject(new Error('no fetch'));
  var timeoutMs = ms || WX_TIMEOUT_MS;
  return new Promise(function (resolve, reject) {
    var done = false;
    var timer = setTimeout(function () { if (!done) { done = true; reject(new Error('timeout ' + timeoutMs + 'ms')); } }, timeoutMs);
    fetch(url).then(function (r) {
      if (done) return;
      if (!r.ok) throw new Error('http ' + r.status);
      return r.text();
    }).then(function (t) { if (!done) { done = true; clearTimeout(timer); resolve(t); } })
      .catch(function (e) { if (!done) { done = true; clearTimeout(timer); reject(e); } });
  });
}
/* 兼容旧调用：无超时限制的普通 fetch JSON */
function fetchJsonSafe(url) {
  if (typeof fetch !== 'function') return Promise.reject(new Error('no fetch'));
  return fetch(url).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); });
}
/* Capacitor Geolocation：先显式检查权限，未授权则申请；授权后取 GPS 位置（含 accuracy 米数）。
   拒绝时错误带 code='denied'，调用方据此给明确提示与重试入口。 */
function capacitorPosition() {
  return new Promise(function (resolve, reject) {
    var G = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Geolocation;
    if (!G || !G.getCurrentPosition) return reject(new Error('no capacitor geolocation'));
    function deniedErr(e) { var er = (e instanceof Error) ? e : new Error('permission denied'); er.code = 'denied'; return er; }
    function take() {
      var pr;
      try { pr = G.getCurrentPosition({ enableHighAccuracy: true, timeout: LOC_TIMEOUT_MS, maximumAge: 60000 }); }
      catch (e) { return reject(e); }
      if (!pr || !pr.then) return reject(new Error('no promise'));
      pr.then(function (p) {
        resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, source: 'gps' });
      }).catch(function (e) {
        /* 插件在权限被拒时也可能直接以错误返回（而非走 requestPermissions 回调） */
        var msg = String((e && e.message) || '');
        if (/denied|permission/i.test(msg)) reject(deniedErr(e));
        else reject(e);
      });
    }
    if (G.checkPermissions) {
      var cp;
      try { cp = G.checkPermissions(); } catch (e) { return take(); }
      if (!cp || !cp.then) return take();
      cp.then(function (st) {
        var s = st && (st.location || st.coarseLocation);
        if (s === 'granted') return take();
        if (s === 'denied') {
          if (G.requestPermissions) {
            G.requestPermissions().then(function (st2) {
              var s2 = st2 && (st2.location || st2.coarseLocation);
              if (s2 === 'granted') take();
              else reject(deniedErr());
            }).catch(function (e) { reject(deniedErr(e)); });
          } else reject(deniedErr());
          return;
        }
        take(); /* prompt 或未知状态：直接取位置，让系统弹框决定 */
      }).catch(function () { take(); });
    } else take();
  });
}
/* 浏览器 navigator.geolocation（WebView 内同样受应用定位权限管辖，仅作第二级回退） */
function browserPosition() {
  return new Promise(function (resolve, reject) {
    try {
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          function (p) { resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, source: 'gps' }); },
          function (err) {
            var e = err || new Error('geolocation denied');
            if (err && err.code === 1) e.code = 'denied';
            reject(e);
          },
          { enableHighAccuracy: true, timeout: LOC_TIMEOUT_MS, maximumAge: 60000 });
      } else reject(new Error('no geolocation'));
    } catch (e) { reject(e); }
  });
}
/* 英文城市名 → 中文城市名：用城市库拼音精确/前缀匹配（ipwho.is 返回英文城市名） */
function matchEnglishCity(enName) {
  var q = String(enName || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!q || typeof CITY_INDEX === 'undefined') return '';
  var best = null;
  CITY_INDEX.forEach(function (it) {
    var py = String(it.py || '').replace(/ /g, '');
    if (py === q) best = it.n;
  });
  if (best) return best;
  CITY_INDEX.forEach(function (it) {
    if (best) return;
    var py = String(it.py || '').replace(/ /g, '');
    if (py && py.indexOf(q) === 0) best = it.n;
  });
  return best || '';
}
/* IP 定位：只精确到城市。https 优先（App 页面为 https，http 会被混合内容拦截）；
   ipwho.is（https）主用，ip-api.com（http，仅当 WebView 允许混合内容时才通）备选。 */
function ipPosition() {
  return fetchJsonTimeout('https://ipwho.is/', WX_TIMEOUT_MS).then(function (j) {
    if (!j || !j.success || !j.city) throw new Error('ipwho no city');
    return { lat: j.latitude, lng: j.longitude, accuracy: null, source: 'ip', city: matchEnglishCity(j.city) };
  }).catch(function () {
    return fetchJsonTimeout('http://ip-api.com/json/?lang=zh-CN', WX_TIMEOUT_MS).then(function (j) {
      if (!j || j.status !== 'success' || !j.city) throw new Error('ip-api no city');
      return { lat: j.lat, lng: j.lon, accuracy: null, source: 'ip', city: j.city };
    });
  });
}
/* 坐标 → 城市名：BigDataCloud 反向地理编码（免 key，https）；失败则离线算城市库最近城市（150km 内才认） */
function nearestCityName(lat, lng) {
  var best = null, bestD = Infinity;
  Object.keys(CITY_DB).forEach(function (n) {
    var c = CITY_DB[n];
    if (!c || !c.lat || !c.lng) return;
    var d = haversineKm(lat, lng, c.lat, c.lng);
    if (d < bestD) { bestD = d; best = n; }
  });
  return best && bestD <= 150 ? { name: best, km: bestD } : null;
}
function resolveCityFromCoords(lat, lng) {
  return fetchJsonTimeout('https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=' + lat + '&longitude=' + lng + '&localityLanguage=zh', WX_TIMEOUT_MS)
    .then(function (j) {
      var city = (j && (j.city || j.locality || j.principalSubdivision || '')) || '';
      if (city) return city;
      throw new Error('no city');
    })
    .catch(function () {
      var n = nearestCityName(lat, lng);
      return n ? n.name : '';
    });
}
/* 当前位置到第一站城市的耗时估算：同城驾车/地铁；≤300km 高铁 250km/h；>300km 飞机 800km/h + 2 小时 */
function originEstimateText(lat, lng, firstCity) {
  var info = cityInfo(firstCity);
  if (!info || !info.lat || !info.lng) return null;
  var km = haversineKm(lat, lng, info.lat, info.lng);
  if (km < 50) return '距' + firstCity + '约' + km.toFixed(0) + '公里，同城约' + Math.round(km / 30 * 60 + 10) + '分钟（估算）';
  if (km <= 300) return '距' + firstCity + '约' + Math.round(km) + '公里，高铁约' + (km / 250).toFixed(1) + '小时（估算）';
  return '距' + firstCity + '约' + Math.round(km) + '公里，飞机约' + (km / 800 + 2).toFixed(1) + '小时（含机场耗时，估算）';
}
function plannerOriginText() {
  if (!planner || !planner.myLocation || !planner.cities.length) return '';
  var first = planner.cities[0].name;
  var est = originEstimateText(planner.myLocation.lat, planner.myLocation.lng, first);
  /* 精度必须如实标注：IP 定位只精确到城市；GPS 显示误差米数 */
  var acc = '';
  if (planner.myLocation.source === 'ip') acc = '（IP 定位，仅精确到城市）';
  else if (planner.myLocation.accuracy != null) acc = '（GPS，误差约 ' + Math.round(planner.myLocation.accuracy) + ' 米）';
  return '从我的位置出发（' + planner.myLocation.label + acc + '）→ ' + first + (est ? '：' + est : '');
}
function plannerOriginBannerHtml() {
  var txt = plannerOriginText();
  if (!txt) return '';
  return '<div class="origin-banner">📍 ' + esc(txt) + '</div>';
}
function setLocStatus(msg) { var el = $('pl-loc-status'); if (el) el.textContent = msg; }
function showLocRetry(show) { var b = $('btn-pl-locate-retry'); if (b) b.style.display = show ? '' : 'none'; }
function accuracyText(pos) { return (pos.accuracy != null) ? '误差约 ' + Math.round(pos.accuracy) + ' 米' : ''; }
function locateMe() {
  if (!planner) return;
  showLocRetry(false);
  setLocStatus('📍 正在请求定位权限并通过 GPS 定位…');
  function applyPos(pos, city) {
    planner.myLocation = { lat: pos.lat, lng: pos.lng, city: city || '', label: city || (pos.lat.toFixed(4) + ', ' + pos.lng.toFixed(4)), source: pos.source, accuracy: pos.accuracy };
    if (city) {
      planner.origin = city;
      var inp = $('pl-origin'); if (inp) inp.value = city;
    }
    renderPlanner();
  }
  function deniedStatus() {
    setLocStatus('📍 定位权限被拒绝：请在手机「设置 → 应用 → 旅行行程规划 → 权限」中开启定位权限，然后点「重新定位」；也可以直接在上方手动输入出发城市。');
    showLocRetry(true);
  }
  function failAll() {
    setLocStatus('📍 定位失败：GPS、网络与 IP 定位都不可用。请在上方手动输入出发城市，或点「重新定位」再试一次。');
    showLocRetry(true);
    toast('定位失败，请手动输入出发城市');
  }
  function finishGps(pos, kindLabel) {
    setLocStatus('📍 ' + kindLabel + '已定位（' + accuracyText(pos) + '），正在解析城市名…');
    return resolveCityFromCoords(pos.lat, pos.lng).then(function (city) {
      applyPos(pos, city);
      if (city) setLocStatus('📍 已定位到' + city + '（' + kindLabel + '，' + accuracyText(pos) + '），出发城市已自动填入；到第一站的路程见上方时间轴（估算）。坐标仅用于解析城市名，不保存上传。');
      else { setLocStatus('📍 已定位（' + kindLabel + '，' + accuracyText(pos) + '），未能解析出城市名，请手动选择出发城市。'); showLocRetry(true); }
    });
  }
  capacitorPosition().then(function (pos) {
    return finishGps(pos, 'GPS');
  }).catch(function (e) {
    if (e && e.code === 'denied') { deniedStatus(); return; }
    setLocStatus('📍 GPS 信号弱或超时，正在尝试网络定位…');
    return browserPosition().then(function (pos) {
      return finishGps(pos, '网络定位');
    }).catch(function (e2) {
      if (e2 && e2.code === 'denied') { deniedStatus(); return; }
      setLocStatus('📍 GPS 与网络定位都失败，正在通过 IP 定位城市（仅精确到城市）…');
      return ipPosition().then(function (pos) {
        applyPos(pos, pos.city);
        if (pos.city) setLocStatus('📍 IP 定位到' + pos.city + '（IP 定位，仅精确到城市），出发城市已自动填入；如需更精确的位置请开启 GPS 后点「重新定位」。');
        else { setLocStatus('📍 IP 定位成功但未能识别出城市，请手动输入出发城市。'); showLocRetry(true); }
      }).catch(function () { failAll(); });
    });
  });
}

/* ---------- v1.3.3：目的地天气（只用国内源；真实预报优先，气候参考仅为最后兜底） ----------
   v1.3.2 的 Open-Meteo → wttr.in → 7timer 全是境外源，大陆网络下不稳定，全部下线（含 Open-Meteo
   geocoding：两新源按城市名/城市代码查询，不再需要经纬度）。
   新回退链（WEATHER-SOURCES-v1.3.3.md，2026-12-07 curl 实测）：
   uapis.cn（主，免 key 免注册，城市名直查，一次调用取全 7 日预报）→ 中国天气网 weather.com.cn
   （备，需 45 城代码表；当天走 dingzhi 当日接口，其余日期解析 7 日页内嵌 hour3data 逐 3 小时数据
   推导逐日高低温）→ 本地 CLIMATE 当季气候参考。
   每个源 8 秒超时；真实预报标注来源与更新时间；气候参考必须标注“气候参考，非实时预报”，
   绝不冒充实时预报；全部失败（含无气候数据）时显示“天气暂不可用”并给重试按钮。
   注意：weather.com.cn 未公开接口、无 CORS 头，WebView 内可能被跨域拦截——失败时静默走下一级，
   不抛错；uapis.cn 实测回 Access-Control-Allow-Origin: https://localhost，主源可在 App 内用。 */
var weatherCache = {};
var weatherPending = {};
var wxUapisCache = {}; /* uapis.cn 按城市缓存整份 7 日预报：一次调用覆盖行程每一天 */
var wxCurrent = {}; /* 每个天气芯片当前应显示的 city|date：后发起的请求接管芯片，先发起的旧请求回来不再画（切日子/重进详情页时不串日） */
var WX_SOURCE_LABEL = { 'uapis': 'uapis.cn', 'weather-cn': '中国天气网' };
/* 中国天气网 9 位城市代码（45 重点城；WEATHER-SOURCES-v1.3.3.md §4，2026-12-07 核验 45/45）。
   注意同名区县陷阱：西安 101110101（非 101050311），大同 101100201（非 101050910）。非 45 城走 uapis.cn 直查，不用代码表。 */
var WX_CITY_CODE = {
  '北京': '101010100', '上海': '101020100', '广州': '101280101', '深圳': '101280601', '成都': '101270101',
  '重庆': '101040100', '西安': '101110101', '杭州': '101210101', '南京': '101190101', '武汉': '101200101',
  '长沙': '101250101', '昆明': '101290101', '大理': '101290201', '丽江': '101291401', '厦门': '101230201',
  '青岛': '101120201', '天津': '101030100', '苏州': '101190401', '香港': '101320101', '澳门': '101330101',
  '三亚': '101310201', '哈尔滨': '101050101', '沈阳': '101070101', '济南': '101120101', '郑州': '101180101',
  '福州': '101230101', '南昌': '101240101', '贵阳': '101260101', '兰州': '101160101', '乌鲁木齐': '101130101',
  '宁波': '101210401', '无锡': '101190201', '扬州': '101190601', '泉州': '101230501', '桂林': '101300501',
  '张家界': '101251101', '洛阳': '101180901', '烟台': '101120501', '拉萨': '101140101', '西宁': '101150101',
  '呼和浩特': '101080101', '大同': '101100201', '延安': '101110300', '嘉兴': '101210301', '黄山': '101221001'
};
function wxTodayStr() {
  var n = new Date();
  return n.getFullYear() + '-' + ('0' + (n.getMonth() + 1)).slice(-2) + '-' + ('0' + n.getDate()).slice(-2);
}
function wxDateAdd(dateStr, n) {
  var t = new Date(+dateStr.slice(0, 4), +dateStr.slice(5, 7) - 1, +dateStr.slice(8, 10) + n);
  return t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2);
}
function wxUpdatedNow() {
  var now = new Date();
  return (now.getMonth() + 1) + '月' + now.getDate() + '日 ' +
    (now.getHours() < 10 ? '0' : '') + now.getHours() + ':' + (now.getMinutes() < 10 ? '0' : '') + now.getMinutes();
}
function seasonOf(dateStr) {
  var m = parseInt(String(dateStr).slice(5, 7), 10);
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'winter';
}
function climateFor(city, dateStr) {
  try {
    if (typeof CLIMATE !== 'undefined' && CLIMATE && CLIMATE[city]) {
      var c = CLIMATE[city][seasonOf(dateStr)];
      if (c) return { hi: c.hi, lo: c.lo, desc: c.desc, source: 'climate' };
    }
  } catch (e) { /* 数据文件未就绪时静默降级 */ }
  return null;
}
/* 主源 uapis.cn：免 key 免注册，城市名直查；一次调用返回 7 日 forecast[]，按 date 对齐到行程的每一天。
   实测 2026-12-07：北京 阴 2/-5℃、广州 雷阵雨 26/23℃，与中国天气网交叉核对一致。 */
function wxFromUapis(cityName, dateStr) {
  var cached = wxUapisCache[cityName];
  var p = cached ? Promise.resolve(cached)
    : fetchJsonTimeout('https://uapis.cn/api/v1/misc/weather?city=' + encodeURIComponent(cityName) + '&forecast=true&extended=true', WX_TIMEOUT_MS)
      .then(function (j) {
        var fc = j && j.forecast;
        if (!fc || !fc.length) throw new Error('no uapis forecast');
        wxUapisCache[cityName] = fc;
        return fc;
      });
  return p.then(function (fc) {
    var day = null;
    for (var i = 0; i < fc.length; i++) if (fc[i].date === dateStr) { day = fc[i]; break; }
    if (!day || day.temp_max == null || day.temp_min == null) throw new Error('no uapis day ' + dateStr);
    return { hi: day.temp_max, lo: day.temp_min, desc: day.weather_day || '多云', source: 'uapis', updated: wxUpdatedNow() };
  });
}
/* 备源中国天气网 7 日页：解析内嵌 var hour3data（逐 3 小时时段，北京时间）。
   实测结构：{"1d":[...8 条...], "23d":[[...],[...]], "7d":[[...]...]}，三组时段有重叠；
   每条 "07日23时,n01,多云,-2℃,北风,<3级,0"（时间、天气码、天气、温度、风向、风力、降水概率）。
   逐日最高/最低温 = 当日各时段温度的最大/最小值；白天天气 = 白天时段（08–17 时）出现最多的天气。 */
function wxParseHour3data(html, dateStr) {
  var idx = html.indexOf('var hour3data');
  if (idx < 0) throw new Error('no hour3data');
  var start = html.indexOf('{', idx);
  if (start < 0) throw new Error('no hour3data obj');
  var depth = 0, inStr = false, esc = false, end = -1;
  for (var i = start; i < html.length; i++) {
    var c = html.charAt(i);
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; }
    else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  if (end < 0) throw new Error('hour3data unbalanced');
  var data;
  try { data = JSON.parse(html.slice(start, end + 1)); } catch (e) { throw new Error('hour3data parse'); }
  var slots = {}; /* 日号 -> [{hour, temp, desc}]，三组重叠时段按（日，时）去重 */
  function addSlot(s) {
    if (typeof s !== 'string') return;
    var parts = s.split(',');
    if (parts.length < 4) return;
    var m = parts[0].match(/^(\d{1,2})日(\d{1,2})时$/);
    if (!m) return;
    var temp = parseFloat(parts[3]);
    if (isNaN(temp)) return;
    var day = parseInt(m[1], 10), hour = parseInt(m[2], 10);
    var list = slots[day] || (slots[day] = []);
    for (var k = 0; k < list.length; k++) if (list[k].hour === hour) return;
    list.push({ hour: hour, temp: temp, desc: parts[2] || '多云' });
  }
  function walk(v) {
    if (typeof v === 'string') addSlot(v);
    else if (v && typeof v === 'object') { for (var k in v) walk(v[k]); }
  }
  walk(data);
  /* 7 日窗口 = 今天…今天+6（本地日期）；7 天内日号唯一，跨月也不会歧义 */
  var today = wxTodayStr();
  for (var d = 0; d < 7; d++) {
    var ds = wxDateAdd(today, d);
    if (ds !== dateStr) continue;
    var list = slots[parseInt(ds.slice(8, 10), 10)];
    if (!list || !list.length) throw new Error('no weather.cn day ' + dateStr);
    var hi = null, lo = null, dayDesc = {}, dayCount = 0, allDesc = {};
    list.forEach(function (s) {
      if (hi == null || s.temp > hi) hi = s.temp;
      if (lo == null || s.temp < lo) lo = s.temp;
      allDesc[s.desc] = (allDesc[s.desc] || 0) + 1;
      if (s.hour >= 8 && s.hour <= 17) { dayDesc[s.desc] = (dayDesc[s.desc] || 0) + 1; dayCount++; }
    });
    var pool = dayCount ? dayDesc : allDesc, desc = '多云', best = 0;
    for (var k2 in pool) if (pool[k2] > best) { best = pool[k2]; desc = k2; }
    return { hi: hi, lo: lo, desc: desc, source: 'weather-cn', updated: wxUpdatedNow() };
  }
  throw new Error('weather.cn date out of 7d window ' + dateStr);
}
/* 备源中国天气网：非 45 城无代码表时跳过本级（走 uapis.cn 直查或气候兜底）。
   当天用 dingzhi 当日接口（hour3data 当天只有剩余时段，取不全当日高低温）；
   其余日期解析 7 日页 hour3data。 */
function wxFromWeatherCn(cityName, dateStr) {
  var code = WX_CITY_CODE[cityName];
  if (!code) return Promise.reject(new Error('no weather.cn code for ' + cityName));
  if (dateStr === wxTodayStr()) {
    return fetchTextTimeout('https://d1.weather.com.cn/dingzhi/' + code + '.html', WX_TIMEOUT_MS).then(function (txt) {
      var m = txt.match(/"weatherinfo":(\{[^}]*\})/);
      if (!m) throw new Error('no dingzhi weatherinfo');
      var info;
      try { info = JSON.parse(m[1]); } catch (e) { throw new Error('dingzhi parse'); }
      var hi = parseFloat(info.temp), lo = parseFloat(info.tempn);
      if (isNaN(hi) || isNaN(lo) || !info.weather) throw new Error('no dingzhi temp');
      return { hi: hi, lo: lo, desc: info.weather, source: 'weather-cn', updated: wxUpdatedNow() };
    });
  }
  return fetchTextTimeout('https://www.weather.com.cn/weather/' + code + '.shtml', WX_TIMEOUT_MS)
    .then(function (txt) { return wxParseHour3data(txt, dateStr); });
}
function loadDayWeather(trip, dateStr, cityName, elId) {
  var targetId = elId || 'day-weather';
  var key = cityName + '|' + dateStr;
  wxCurrent[targetId] = key; /* 本次请求接管芯片；旧请求即使后回来也不画 */
  function paint(w) {
    if (wxCurrent[targetId] !== key) return; /* 已有更新的请求接管了这个芯片，旧结果不画 */
    var el = $(targetId);
    if (!el) return;
    if (!w) {
      el.innerHTML = '🌤️ 天气暂不可用 <button class="mini-btn wx-retry" type="button">重试</button>';
    } else {
      var hi = (w.hi == null ? '—' : Math.round(w.hi) + '°');
      var lo = (w.lo == null ? '—' : Math.round(w.lo) + '°');
      if (w.source === 'climate') {
        el.innerHTML = '🌤️ ' + esc(cityName) + ' ' + esc(w.desc) + ' · 白天约 ' + hi + ' / 夜间约 ' + lo +
          ' <span class="wx-src">气候参考，非实时预报</span>' +
          ' <button class="mini-btn wx-retry" type="button">重试</button>';
      } else {
        el.innerHTML = '🌤️ ' + esc(cityName) + ' ' + esc(w.desc) + ' · 白天 ' + hi + ' / 夜间 ' + lo +
          ' <span class="wx-src">来源 ' + esc(WX_SOURCE_LABEL[w.source] || w.source) + ' · 更新 ' + esc(w.updated || '') + '</span>';
      }
    }
    var b = el.querySelector('.wx-retry');
    if (b) b.addEventListener('click', function () {
      delete weatherCache[key];
      delete weatherPending[key];
      delete wxUapisCache[cityName]; /* 重试要真重试：连整份 7 日预报缓存一起清 */
      el.innerHTML = '🌤️ 天气加载中…';
      loadDayWeather(trip, dateStr, cityName, targetId);
    });
  }
  if (weatherCache[key]) { paint(weatherCache[key]); return Promise.resolve(weatherCache[key]); }
  if (weatherPending[key]) return weatherPending[key].then(function (w) { paint(w); return w; });
  /* 国内源回退链：uapis.cn → 中国天气网 → 本地 CLIMATE；两源均按城市名/城市代码查询，不再用经纬度 */
  var p = wxFromUapis(cityName, dateStr)
    .catch(function () { return wxFromWeatherCn(cityName, dateStr); });
  var finalP = p.catch(function () { return climateFor(cityName, dateStr); })
    .then(function (w) { if (w) weatherCache[key] = w; delete weatherPending[key]; paint(w); return w; })
    .catch(function () { delete weatherPending[key]; paint(null); return null; });
  weatherPending[key] = finalP;
  return finalP;
}
/* ---------- v1.3.4：带天气的日历（只用国内源的真实预报；窗口外不显示、不编造） ----------
   预报窗口 = 今天…今天+6（uapis.cn / 中国天气网的 7 日预报范围）。日历图标只来自这两个源；
   刻意不用 CLIMATE 气候参考（那不是预报），窗口外的日子只显示日期与“无预报”，绝不编造图标。
   一次取回整份 7 日预报（复用 wxUapisCache），失败时逐日问中国天气网；两源都失败则显示
   “天气暂不可用 + 重试”，不画任何图标。 */
function wxIconForDesc(desc) {
  var d = String(desc || '');
  if (/雷/.test(d)) return '⛈️';
  if (/雪|冰/.test(d)) return '🌨️';
  if (/雨/.test(d)) return '🌧️';
  if (/雾|霾|沙尘/.test(d)) return '🌫️';
  if (/晴/.test(d)) return '☀️';
  if (/多云/.test(d)) return '⛅';
  if (/阴/.test(d)) return '☁️';
  return '🌤️';
}
var wxCalData = {};  /* city -> {dateStr: {hi, lo, desc, source}}，只存真实预报 */
var wxCalState = {}; /* containerId -> {key, status: 'loading'|'ok'|'fail', city, start, days} */
function wxForecastWeek(cityName) {
  /* 返回 Promise<{date: {hi, lo, desc, source}}>，只含预报窗口内的日子。 */
  function fromUapis() {
    var days = [];
    for (var i = 0; i < 7; i++) days.push(wxDateAdd(wxTodayStr(), i));
    return Promise.all(days.map(function (ds) {
      return wxFromUapis(cityName, ds).then(function (w) { return { ds: ds, w: w }; }).catch(function () { return null; });
    })).then(function (parts) {
      var out = {};
      parts.forEach(function (p) { if (p) out[p.ds] = { hi: p.w.hi, lo: p.w.lo, desc: p.w.desc, source: 'uapis' }; });
      if (!Object.keys(out).length) throw new Error('empty uapis forecast');
      return out;
    });
  }
  function fromWeatherCn() {
    var days = [];
    for (var i = 0; i < 7; i++) days.push(wxDateAdd(wxTodayStr(), i));
    return Promise.all(days.map(function (ds) {
      return wxFromWeatherCn(cityName, ds).then(function (w) { return { ds: ds, w: w }; }).catch(function () { return null; });
    })).then(function (parts) {
      var out = {};
      parts.forEach(function (p) { if (p) out[p.ds] = { hi: p.w.hi, lo: p.w.lo, desc: p.w.desc, source: 'weather-cn' }; });
      if (!Object.keys(out).length) throw new Error('weather.cn empty');
      return out;
    });
  }
  if (wxCalData[cityName]) return Promise.resolve(wxCalData[cityName]);
  return fromUapis().catch(fromWeatherCn).then(function (out) {
    wxCalData[cityName] = out;
    return out;
  });
}
function wxCalendarHtml(opts, data, status) {
  var start = parseDate(opts.start);
  var end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + opts.days - 1);
  var tripDays = {};
  for (var i = 0; i < opts.days; i++) tripDays[fmtDate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))] = true;
  var todayStr = wxTodayStr();
  var months = [];
  var m = new Date(start.getFullYear(), start.getMonth(), 1);
  while (m <= end) {
    months.push({ y: m.getFullYear(), mo: m.getMonth() });
    m = new Date(m.getFullYear(), m.getMonth() + 1, 1);
  }
  var html = '<div class="wx-cal"><h4>📅 ' + esc(opts.city) + ' 行程日历天气</h4>' +
    '<p class="wx-cal-sub">点一天可改出发日期；只有未来 7 天预报窗口内的日子显示天气图标，窗口外的日子不显示天气、不编造。</p>';
  months.forEach(function (mm) {
    var first = new Date(mm.y, mm.mo, 1);
    var dim = new Date(mm.y, mm.mo + 1, 0).getDate();
    var lead = (first.getDay() + 6) % 7; /* 周一起始 */
    html += '<div class="wx-cal-month">' + mm.y + '年' + (mm.mo + 1) + '月</div><div class="wx-cal-grid">' +
      ['一', '二', '三', '四', '五', '六', '日'].map(function (w) { return '<div class="wx-cal-weekday">' + w + '</div>'; }).join('');
    for (var k = 0; k < lead; k++) html += '<div class="wx-cal-day out-month"></div>';
    for (var d = 1; d <= dim; d++) {
      var ds = fmtDate(new Date(mm.y, mm.mo, d));
      var inTrip = !!tripDays[ds];
      var w = data ? data[ds] : null;
      var cls = 'wx-cal-day' + (inTrip ? ' in-trip' : '') + (ds === opts.start ? ' is-start' : '') + (ds < todayStr ? ' past' : '');
      var inner = '<span class="dnum">' + d + '</span>';
      if (status === 'loading' && inTrip) inner += '<span class="wx">…</span><span class="tmp">加载中</span>';
      else if (w) inner += '<span class="wx" title="' + esc(w.desc) + '">' + wxIconForDesc(w.desc) + '</span><span class="tmp">' + Math.round(w.lo) + '°~' + Math.round(w.hi) + '°</span>';
      else inner += '<span class="wx"></span><span class="tmp">' + (inTrip ? '无预报' : '') + '</span>';
      html += '<div class="' + cls + '" data-calday="' + ds + '">' + inner + '</div>';
    }
    html += '</div>';
  });
  if (status === 'fail') {
    html += '<p class="wx-cal-foot">天气暂不可用（国内预报源请求失败），可点重试；预报窗口外的日子本来就不显示天气。 <button class="mini-btn wx-retry" type="button" data-calretry>重试</button></p>';
  } else if (data) {
    var src = 'uapis.cn';
    for (var k2 in data) { src = data[k2].source === 'weather-cn' ? '中国天气网' : 'uapis.cn'; break; }
    html += '<p class="wx-cal-foot">天气来源 ' + src + '（真实预报）；超出 7 天预报窗口的日子不显示天气。</p>';
  } else {
    html += '<p class="wx-cal-foot">正在拉取未来 7 天预报…</p>';
  }
  return html + '</div>';
}
function renderWxCalendar(containerId, opts) {
  /* opts: {city, start, days, onPick(dateStr)}。渲染覆盖 start…start+days-1 的月份网格；
     只有真实预报窗口内的日子显示天气图标与温度，窗口外只显示日期、不编造。 */
  var box = $(containerId);
  if (!box) return;
  if (!opts || !opts.city || !opts.start || !(opts.days > 0)) { box.innerHTML = ''; return; }
  var key = opts.city + '|' + opts.start + '|' + opts.days;
  var st = wxCalState[containerId] || (wxCalState[containerId] = {});
  var data = wxCalData[opts.city] || null;
  function paint(status) {
    st.key = key; st.status = status; st.city = opts.city; st.start = opts.start; st.days = opts.days;
    box.innerHTML = wxCalendarHtml(opts, data, status);
    box.querySelectorAll('[data-calday]').forEach(function (b) {
      b.addEventListener('click', function () { if (opts.onPick) opts.onPick(b.getAttribute('data-calday')); });
    });
    var retry = box.querySelector('[data-calretry]');
    if (retry) retry.addEventListener('click', function () {
      delete wxCalData[opts.city];
      delete wxUapisCache[opts.city];
      st.key = '';
      renderWxCalendar(containerId, opts);
    });
  }
  if (st.key === key && st.status !== 'loading') {
    if (st.status === 'ok' && data) { paint('ok'); return; }
    if (st.status === 'fail') { paint('fail'); return; }
  }
  if (st.key === key && st.status === 'loading') { paint('loading'); return; }
  if (data) { paint('ok'); return; }
  paint('loading');
  wxForecastWeek(opts.city).then(function () {
    if ((wxCalState[containerId] || {}).key !== key) return; /* 用户已切走，不画旧结果 */
    data = wxCalData[opts.city] || null;
    paint('ok');
  }).catch(function () {
    if ((wxCalState[containerId] || {}).key !== key) return;
    paint('fail');
  });
}
/* ---------- v1.3.1：一键导航（优先高德；未安装时用网页版；不内嵌地图） ---------- */
function navUrls(lat, lng, name) {
  var n = encodeURIComponent(name || '目的地');
  return {
    amap: 'amapuri://route/plan/?dlat=' + lat + '&dlon=' + lng + '&dname=' + n,
    baidu: 'baidumap://map/direction?destination=' + lat + ',' + lng + '|name:' + n,
    web: 'https://uri.amap.com/navigation?to=' + lng + ',' + lat + ',' + n,
    webSearch: 'https://uri.amap.com/search?keyword=' + n
  };
}
function openNavSheet(name, lat, lng) {
  state.navTarget = { name: name || '目的地', lat: lat, lng: lng };
  $('nav-target-name').textContent = name || '目的地';
  $('nav-target-coord').textContent = (lat && lng)
    ? '经纬度 ' + Number(lat).toFixed(4) + ', ' + Number(lng).toFixed(4)
    : '无精确坐标，将按名称搜索';
  openSheet('sheet-nav');
}
function openNavApp(which) {
  var t = state.navTarget; if (!t) { closeSheet('sheet-nav'); return; }
  var u = navUrls(t.lat, t.lng, t.name);
  try {
    if (which === 'web' || !t.lat || !t.lng) {
      window.open(t.lat ? u.web : u.webSearch, '_blank');
    } else if (which === 'baidu') {
      window.location.href = u.baidu;
    } else {
      window.location.href = u.amap;
    }
  } catch (e) { try { window.open(u.web, '_blank'); } catch (e2) {} }
  closeSheet('sheet-nav');
}

/* ---------- v1.3.1：预算管家 ---------- */
function renderBudget(t) {
  var box = $('budget-box'); if (!box) return;
  var b = t.budget || {};
  var actual = {};
  (t.expenses || []).forEach(function (e) {
    var c = mapExpenseCat(e.cat);
    actual[c] = (actual[c] || 0) + (+e.amount || 0);
  });
  var totalB = 0, totalA = 0;
  var rows = BUDGET_CATS.map(function (c, i) {
    var bv = +b[c] || 0, av = actual[c] || 0;
    totalB += bv; totalA += av;
    var diff = bv - av;
    var diffHtml = bv > 0
      ? (diff >= 0 ? '<span class="under">结余 ' + money(diff) + '</span>' : '<span class="over">超支 ' + money(-diff) + '</span>')
      : '<span style="color:var(--muted)">未设预算</span>';
    return '<div class="budget-row"><span>' + esc(c) + ' · 预算 ' + money(bv) + ' / 实际 ' + money(av) + '</span>' + diffHtml + '</div>';
  }).join('');
  var totalDiff = totalB - totalA;
  box.innerHTML = '<h3>💰 预算管家</h3>' +
    '<div class="budget-grid">' + BUDGET_CATS.map(function (c, i) {
      return '<div class="field"><label>' + esc(c) + '预算（元）</label>' +
        '<input id="budget-' + i + '" type="number" min="0" step="1" inputmode="decimal" placeholder="不填为不限" value="' + (b[c] ? esc(b[c]) : '') + '"></div>';
    }).join('') + '</div>' +
    '<button class="btn ghost small" id="btn-budget-save" type="button">保存预算</button>' +
    '<div style="margin-top:10px">' + rows +
    '<div class="budget-row"><span><b>总计</b> · 预算 ' + money(totalB) + ' / 实际 ' + money(totalA) + '</span>' +
    (totalB > 0 ? (totalDiff >= 0 ? '<span class="under">结余 ' + money(totalDiff) + '</span>' : '<span class="over">超支 ' + money(-totalDiff) + '</span>') : '<span style="color:var(--muted)">未设预算</span>') +
    '</div></div>' +
    '<p class="hint" style="font-size:12px;color:var(--muted);margin-top:8px">记账分类自动对应：餐饮/美食→餐饮，门票/景点→门票，其余归入其他。</p>';
  var sb = $('btn-budget-save');
  if (sb) sb.addEventListener('click', saveBudget);
}
function saveBudget() {
  var t = getTrip(state.tripId); if (!t) return;
  t.budget = t.budget || {};
  BUDGET_CATS.forEach(function (c, i) {
    var el = $('budget-' + i);
    var v = el ? parseFloat(el.value) : NaN;
    if (!isNaN(v) && v > 0) t.budget[c] = v; else delete t.budget[c];
  });
  saveStore(); renderDetail(); toast('预算已保存');
}

/* ---------- v1.3.1：想去清单 ---------- */
function ensureWishlist() {
  if (!Array.isArray(store.wishlist)) store.wishlist = [];
  return store.wishlist;
}
function isWishlisted(city, spot) {
  return ensureWishlist().some(function (w) { return w.city === city && w.spot === spot; });
}
function toggleWishlist(city, spot) {
  var list = ensureWishlist();
  var i = -1;
  list.forEach(function (w, idx) { if (w.city === city && w.spot === spot) i = idx; });
  if (i > -1) { list.splice(i, 1); toast('已取消收藏'); }
  else { list.push({ city: city, spot: spot }); toast('已加入想去清单 ❤️'); }
  saveStore();
}
function renderWishlist() {
  var list = ensureWishlist();
  var box = $('wish-list'); if (!box) return;
  $('wish-empty').style.display = list.length ? 'none' : 'block';
  if (!store.trips.length) {
    box.innerHTML = list.map(function (w) {
      return '<div class="wish-row"><div class="info"><b>' + esc(w.spot) + '</b><span>' + esc(w.city) + '</span></div>' +
        '<span style="font-size:12px;color:var(--muted)">先创建一趟旅行，再加入行程</span>' +
        '<button class="mini-btn" data-unwish="' + esc(w.city) + '|' + esc(w.spot) + '">🗑️</button></div>';
    }).join('');
  } else {
    box.innerHTML = list.map(function (w) {
      var opts = store.trips.map(function (tr) {
        return '<option value="' + tr.id + '">' + esc(tripDest(tr)) + '（' + esc(tr.start) + '）</option>';
      }).join('');
      return '<div class="wish-row"><div class="info"><b>' + esc(w.spot) + '</b><span>' + esc(w.city) + '</span></div>' +
        '<select data-wishtrip="' + esc(w.city) + '|' + esc(w.spot) + '">' + opts + '</select>' +
        '<button class="btn small" data-addwish="' + esc(w.city) + '|' + esc(w.spot) + '" type="button">加入行程</button>' +
        '<button class="mini-btn" data-unwish="' + esc(w.city) + '|' + esc(w.spot) + '">🗑️</button></div>';
    }).join('');
  }
  box.querySelectorAll('[data-addwish]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var parts = btn.getAttribute('data-addwish').split('|');
      var city = parts[0], spot = parts.slice(1).join('|');
      var sel = box.querySelector('[data-wishtrip="' + btn.getAttribute('data-addwish').replace(/"/g, '&quot;') + '"]');
      var tripId = sel ? sel.value : null;
      if (tripId) addWishlistToTrip(tripId, city, spot);
    });
  });
  box.querySelectorAll('[data-unwish]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var parts = btn.getAttribute('data-unwish').split('|');
      toggleWishlist(parts[0], parts.slice(1).join('|'));
      renderWishlist();
    });
  });
}
function addWishlistToTrip(tripId, city, spot) {
  var t = getTrip(tripId); if (!t) return;
  var days = dayList(t);
  var cmap = dayCityMap(t);
  var date = days[0];
  Object.keys(cmap).forEach(function (d) { if (cmap[d].name === city && date === days[0]) date = d; });
  var info = cityInfo(city);
  var sp = info ? info.spots.filter(function (x) { return x[0] === spot; })[0] : null;
  t.stops = t.stops || [];
  t.stops.push({
    id: uid(), date: date, time: '09:00', place: spot, cat: (sp && sp[3]) || '景点',
    no: '', note: (sp ? sp[5] : '') || '来自想去清单', city: city,
    lat: sp ? sp[1] : null, lng: sp ? sp[2] : null
  });
  saveStore();
  toast('已加入「' + tripDest(t) + '」');
}

/* ---------- v1.3.1：酒店推荐（HOTELS 数据同事在 gen-cities.js 里加；无数据回退原有 stay） ---------- */
function hotelRecommendHtml(city) {
  try {
    if (typeof HOTELS !== 'undefined' && HOTELS && HOTELS[city] && HOTELS[city].list && HOTELS[city].list.length) {
      var h = HOTELS[city];
      var items = h.list.map(function (it) {
        return '<li><b>' + esc(it.name) + '</b>' + (it.area ? '（' + esc(it.area) + '）' : '') +
          (it.price ? ' · 参考价' + esc(it.price) + '（非实时房价，核验日期 2026-12-07）' : '') + '</li>';
      }).join('');
      return '<h5>🏨 酒店推荐</h5>' +
        (h.area ? '<p>' + esc(h.area) + '</p>' : '') + '<ul>' + items + '</ul>';
    }
  } catch (e) { /* 数据未就绪时回退 */ }
  return '';
}

/* ---------- v1.3.1：分享行程海报（Canvas 绘制；优先 Capacitor Filesystem + Share，失败回退下载） ---------- */
function shareTripPoster() {
  var t = getTrip(state.tripId); if (!t) return;
  var canvas;
  try { canvas = document.createElement('canvas'); } catch (e) { toast('当前环境不支持生成海报'); return; }
  canvas.width = 720; canvas.height = 1080;
  var ctx;
  try { ctx = canvas.getContext('2d'); } catch (e) { ctx = null; }
  if (!ctx) { toast('当前环境不支持生成海报'); return; }
  var grad = ctx.createLinearGradient(0, 0, 720, 340);
  grad.addColorStop(0, '#0d9488'); grad.addColorStop(1, '#14b8a6');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 720, 340);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 44px sans-serif';
  wrapText(ctx, tripDest(t), 48, 120, 624, 54);
  ctx.font = '30px sans-serif';
  ctx.fillText(t.start + ' → ' + t.end + ' · ' + tripDays(t) + '天 · ' + t.people + '人', 48, 200);
  ctx.font = '28px sans-serif';
  ctx.fillText('🧭 ' + tripCityList(t).map(function (c) { return c.name; }).join(' → '), 48, 250);
  ctx.fillStyle = '#0f766e';
  ctx.fillRect(0, 340, 720, 740);
  ctx.fillStyle = '#ffffff';
  var days = dayList(t);
  var y = 420;
  ctx.font = 'bold 32px sans-serif';
  ctx.fillText('每日亮点', 48, y); y += 30;
  days.slice(0, 5).forEach(function (d, i) {
    var list = (t.stops || []).filter(function (s) { return s.date === d && !s.seg; }).map(function (s) { return s.place; });
    var line = 'D' + (i + 1) + ' ' + d.slice(5) + ' · ' + (list.slice(0, 3).join('、') || '自由活动');
    ctx.font = '26px sans-serif';
    ctx.fillStyle = '#e6f7f4';
    wrapText(ctx, line, 48, y + 28, 624, 34);
    y += 62;
    ctx.fillStyle = '#ffffff';
  });
  if (days.length > 5) { ctx.font = '26px sans-serif'; ctx.fillStyle = '#e6f7f4'; ctx.fillText('……共 ' + days.length + ' 天，详见 App', 48, y + 28); }
  ctx.font = '24px sans-serif';
  ctx.fillStyle = '#bfe8e2';
  ctx.fillText('旅行行程规划 · 行程为本地推荐参考，出行前请复核', 48, 1020);
  function fallbackDownload() {
    try {
      var url = canvas.toDataURL('image/png');
      var a = document.createElement('a');
      a.href = url; a.download = (tripDest(t) || '行程') + '-海报.png';
      document.body.appendChild(a); a.click(); a.remove();
      toast('海报已下载');
    } catch (e) {
      try { window.open(canvas.toDataURL('image/png'), '_blank'); } catch (e2) { toast('海报生成失败'); }
    }
  }
  try {
    var C = window.Capacitor, FS = C && C.Plugins && C.Plugins.Filesystem, SH = C && C.Plugins && C.Plugins.Share;
    if (FS && SH && FS.writeFile && SH.share && canvas.toBlob) {
      canvas.toBlob(function (blob) {
        if (!blob) { fallbackDownload(); return; }
        try {
          var reader = new FileReader();
          reader.onloadend = function () {
            var base64 = String(reader.result || '').split(',')[1];
            if (!base64) { fallbackDownload(); return; }
            var wp = FS.writeFile({ path: 'trip-poster.png', data: base64, directory: 'CACHE' });
            if (wp && wp.then) wp.then(function (r) {
              var sp = SH.share({ title: '分享行程', text: tripDest(t) + ' ' + t.start + ' → ' + t.end, url: r.uri, dialogTitle: '分享行程海报' });
              if (sp && sp.catch) sp.catch(function () { fallbackDownload(); });
            }).catch(function () { fallbackDownload(); });
            else fallbackDownload();
          };
          reader.readAsDataURL(blob);
        } catch (e) { fallbackDownload(); }
      });
      return;
    }
  } catch (e) { /* 降级下载 */ }
  fallbackDownload();
}
function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  var chars = String(text).split('');
  var line = '';
  var yy = y;
  chars.forEach(function (ch) {
    var test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line) { ctx.fillText(line, x, yy); line = ch; yy += lineHeight; }
    else line = test;
  });
  if (line) ctx.fillText(line, x, yy);
}

/* ---------- v1.3.6：新建行程照 Gooh 做 ----------
   流程：单页表单（view-create）→ 目的地弹层（sheet-dest）/ 日期弹层（sheet-dates）
   → 选点页（view-pick）→ 方案预览页（view-preview）→ 行程详情（现有 view-detail）。
   行程数据结构沿用现有格式（{id, name?, dest, cities:[{name,days}], origin, start, end,
   people, color, cover, stops, expenses, packing}），旧数据无 name 时显示目的地；
   预览期间行程只存在内存里（createFlow.previewTrip），点“保存当前方案”才写入 store，
   所以旧版 localStorage 里的行程、开支、行李、想去清单原样保留。 */
function tripDisplayName(t) { return (t && t.name) ? t.name : tripDest(t); }
function fmtDateCN(dateStr) {
  var d = parseDate(dateStr);
  return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
}
function previewDayLabel(dateStr) {
  var d = parseDate(dateStr);
  var week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
  return (d.getMonth() + 1) + '.' + d.getDate() + ' ' + week;
}
/* 2026 年法定节假日（国务院办公厅《关于 2026 年部分节假日安排的通知》，
   国办发明电〔2025〕7 号，2025-11-04 发布）：元旦 1/1–1/3，春节 2/15–2/23，
   清明 4/4–4/6，劳动节 5/1–5/5，端午 6/19–6/21，中秋 9/25–9/27，国庆 10/1–10/7。
   只标 2026 年——2027 年安排尚未公布，不编造。 */
var HOLIDAYS_2026 = (function () {
  var out = {};
  function fill(start, end, name) {
    var cur = parseDate(start), last = parseDate(end);
    while (cur <= last) { out[fmtDate(cur)] = name; cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 1); }
  }
  fill('2026-01-01', '2026-01-03', '元旦');
  fill('2026-02-15', '2026-02-23', '春节');
  fill('2026-04-04', '2026-04-06', '清明');
  fill('2026-05-01', '2026-05-05', '劳动节');
  fill('2026-06-19', '2026-06-21', '端午');
  fill('2026-09-25', '2026-09-27', '中秋');
  fill('2026-10-01', '2026-10-07', '国庆');
  return out;
})();
function holidayNameFor(dateStr) { return HOLIDAYS_2026[dateStr] || ''; }

var CF_HOT_CITIES = ['重庆', '北京', '成都', '昆明', '上海', '西安', '大理', '厦门'];
var createFlow = null;
function createFlowReset() {
  var today = fmtDate(new Date());
  var end = new Date(); end.setDate(end.getDate() + 5);
  createFlow = {
    cities: [],                 /* [城市名]，按选择顺序 */
    start: today, end: fmtDate(end),
    pickCity: '',               /* 选点页当前城市 */
    pickTab: 'spots',           /* spots | guide */
    picked: {},                 /* 城市名 -> 已选景点名数组 */
    pickedFood: {},             /* 城市名 -> 已选美食/打卡名数组 */
    previewTrip: null,          /* 方案预览的行程（内存里，未保存） */
    previewDay: null,
    previewRoute: null          /* {date, text} */
  };
}
function createFlowTotalDays() {
  if (!createFlow || !createFlow.start || !createFlow.end) return 0;
  return dayList({ start: createFlow.start, end: createFlow.end }).length;
}
function createFlowDateText() {
  if (!createFlow || !createFlow.start || !createFlow.end) return '';
  return fmtDateCN(createFlow.start) + ' — ' + fmtDateCN(createFlow.end) + ' · 共' + createFlowTotalDays() + '天';
}
/* 各城市分几天：先按建议天数，再按总天数缩放（多退少补都在最后一个城市调，至少 1 天） */
function allocCityDays(names, totalDays) {
  var days = names.map(function (n) { return suggestedDays(n); });
  var sum = days.reduce(function (s, d) { return s + d; }, 0);
  var i = days.length - 1;
  while (sum > totalDays && i >= 0) {
    while (days[i] > 1 && sum > totalDays) { days[i]--; sum--; }
    i--;
  }
  while (sum < totalDays && days.length) { days[days.length - 1]++; sum++; }
  return days;
}
function createFlowCitiesWithDays() {
  var days = allocCityDays(createFlow.cities, Math.max(createFlow.cities.length, createFlowTotalDays() || 0));
  return createFlow.cities.map(function (n, i) { return { name: n, days: days[i] }; });
}
function createFlowTripBase() {
  return {
    id: uid(),
    name: ($('cf-name').value || '').trim() || '我的旅行计划',
    dest: createFlow.cities.join(' → '),
    cities: createFlowCitiesWithDays(),
    origin: '',
    start: createFlow.start, end: createFlow.end, people: 2,
    color: COVER_COLORS[Math.floor(Math.random() * COVER_COLORS.length)],
    cover: Math.floor(Math.random() * COVER_EMOJI.length),
    stops: [], expenses: [], packing: []
  };
}
function openCreateFlow() {
  createFlowReset();
  $('cf-name').value = '我的旅行计划';
  showView('view-create');
  renderCreateFlow();
}
function renderCreateFlow() {
  if (!createFlow) return;
  var chipsBox = $('cf-chips');
  chipsBox.innerHTML = createFlow.cities.map(function (n) {
    return '<span class="cf-chip">' + esc(n) + '<button data-cfdel="' + esc(n) + '" type="button" title="移除">✕</button></span>';
  }).join('');
  chipsBox.querySelectorAll('[data-cfdel]').forEach(function (b) {
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      createFlow.cities = createFlow.cities.filter(function (n) { return n !== b.getAttribute('data-cfdel'); });
      renderCreateFlow();
    });
  });
  var ph = $('cf-dest-ph');
  if (createFlow.cities.length) {
    ph.textContent = '已选 ' + createFlow.cities.length + ' 个目的地：' + createFlow.cities.join('、');
    ph.classList.add('filled');
  } else {
    ph.textContent = '📍 点这里选择目的地，可多选';
    ph.classList.remove('filled');
  }
  var hotBox = $('cf-hot');
  hotBox.innerHTML = CF_HOT_CITIES.map(function (n) {
    var on = createFlow.cities.indexOf(n) > -1;
    return '<button class="chip' + (on ? ' on' : '') + '" data-cfhot="' + esc(n) + '" type="button">' + (on ? '✓ ' : '＋ ') + esc(n) + '</button>';
  }).join('');
  hotBox.querySelectorAll('[data-cfhot]').forEach(function (b) {
    b.addEventListener('click', function () { toggleCreateCity(b.getAttribute('data-cfhot')); });
  });
  var dt = $('cf-dates-text');
  var txt = createFlowDateText();
  if (txt) { dt.textContent = '📅 ' + txt; dt.classList.add('filled'); }
  else { dt.textContent = '📅 请选择出行日期'; dt.classList.remove('filled'); }
  $('cf-permit').style.display = createFlow.cities.some(function (n) { return cityNeedsPermit(n); }) ? 'block' : 'none';
}
function toggleCreateCity(name) {
  var i = createFlow.cities.indexOf(name);
  if (i > -1) createFlow.cities.splice(i, 1);
  else createFlow.cities.push(name);
  renderCreateFlow();
  if ($('sheet-dest').classList.contains('open')) renderDestSheet();
}
/* 直接创建 / 创建空白计划：建空白行程（不含任何地点），进现有详情页 */
function createBlankTripFromFlow() {
  if (!createFlow.cities.length) { toast('请先选择目的地'); return; }
  if (!createFlow.start || !createFlow.end) { toast('请先选择出行日期'); return; }
  var trip = createFlowTripBase();
  store.trips.unshift(trip);
  saveStore();
  createFlow.previewTrip = null;
  toast('旅行已创建');
  openTrip(trip.id);
}

/* ---------- 目的地选择器 ---------- */
var destSheet = { tab: 'domestic', q: '' };
function openDestSheet() {
  destSheet = { tab: 'domestic', q: '' };
  $('dest-search').value = '';
  renderDestSheet();
  openSheet('sheet-dest');
}
function destRowHtml(r) {
  var on = createFlow.cities.indexOf(r.name) > -1;
  var sub = r.level === 'county' ? esc(r.parent || '') + ' · 县城' : '';
  return '<button class="dest-row' + (on ? ' on' : '') + '" data-dest="' + esc(r.name) + '" type="button">' +
    '<span class="dest-name">' + esc(r.name) + '</span>' +
    (sub ? '<span class="dest-sub">' + sub + '</span>' : '') +
    '<span class="dest-check">' + (on ? '✓' : '') + '</span></button>';
}
function renderDestSheet() {
  document.querySelectorAll('[data-desttab]').forEach(function (b) {
    b.classList.toggle('on', b.getAttribute('data-desttab') === destSheet.tab);
  });
  var body = $('dest-body'), az = $('dest-az');
  var q = (destSheet.q || '').trim();
  if (destSheet.tab === 'overseas') {
    body.innerHTML = '<div class="dest-empty"><span class="big">🌍</span>国外城市即将上线<br>目前只支持国内目的地，敬请期待</div>';
    az.innerHTML = '';
    return;
  }
  if (q) {
    var results = searchCities(q, 30);
    az.innerHTML = '';
    if (!results.length) {
      body.innerHTML = '<div class="dest-empty"><span class="big">🔍</span>没有找到「' + esc(q) + '」<br>换个名字试试，或直接点下面的城市</div>' +
        '<button class="dest-row" data-dest="' + esc(q) + '" type="button"><span class="dest-name">＋ 直接添加「' + esc(q) + '」（通用推荐）</span><span class="dest-check"></span></button>';
    } else {
      body.innerHTML = '<div class="dest-sec">找到 ' + results.length + ' 个相关地点</div><div class="dest-list">' +
        results.map(destRowHtml).join('') + '</div>';
    }
  } else {
    /* 热门九宫格 + A-Z 分组列表（按拼音首字母分组，来自现有 CITY_INDEX，1745 地名） */
    var groups = {};
    CITY_INDEX.forEach(function (it) {
      var letter = (it.ini || '?')[0].toUpperCase();
      (groups[letter] = groups[letter] || []).push(it);
    });
    var letters = Object.keys(groups).sort();
    var html = '<div class="dest-sec">热门地点</div><div class="dest-hot-grid">' +
      POPULAR_CITIES.slice(0, 9).map(function (n) {
        var on = createFlow.cities.indexOf(n) > -1;
        return '<button class="chip' + (on ? ' on' : '') + '" data-dest="' + esc(n) + '" type="button">' + (on ? '✓ ' : '') + esc(n) + '</button>';
      }).join('') + '</div>';
    letters.forEach(function (L) {
      html += '<div class="dest-sec" id="dest-sec-' + L + '">' + L + '</div><div class="dest-list">' +
        groups[L].map(function (it) {
          return destRowHtml({ name: it.n, level: it.lv, parent: it.parent });
        }).join('') + '</div>';
    });
    body.innerHTML = html;
    az.innerHTML = letters.map(function (L) {
      return '<button data-az="' + L + '" type="button">' + L + '</button>';
    }).join('');
    az.querySelectorAll('[data-az]').forEach(function (b) {
      b.addEventListener('click', function () {
        var sec = $('dest-sec-' + b.getAttribute('data-az'));
        if (sec) { try { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { sec.scrollIntoView(); } }
      });
    });
  }
  body.querySelectorAll('[data-dest]').forEach(function (b) {
    b.addEventListener('click', function () { toggleCreateCity(b.getAttribute('data-dest')); });
  });
}

/* ---------- 日期选择器 ---------- */
var dateSheet = null;
function openDatesSheet() {
  var today = fmtDate(new Date());
  var start = createFlow.start || today;
  var days = createFlowTotalDays() || 6;
  var d = parseDate(start);
  dateSheet = {
    mode: 'dates',
    y: d.getFullYear(), m: d.getMonth(),
    selStart: start, selEnd: createFlow.end || fmtDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days - 1)),
    days: days,
    wxCity: createFlow.cities[0] || '',
    wxLoaded: false
  };
  renderDatesSheet();
  openSheet('sheet-dates');
  /* 天气图标：复用现有国内预报链（uapis.cn → 中国天气网），只画未来 7 天窗口内的日子 */
  if (dateSheet.wxCity && typeof wxForecastWeek === 'function') {
    try {
      var p = wxForecastWeek(dateSheet.wxCity);
      if (p && p.then) {
        p.then(function () {
          dateSheet.wxLoaded = true;
          if ($('sheet-dates').classList.contains('open')) renderDatesSheet();
        }).catch(function () { /* 预报失败：不画图标，不阻塞选日期 */ });
      }
    } catch (e) { /* 预报失败不影响选日期 */ }
  }
}
function renderDatesSheet() {
  if (!dateSheet) return;
  document.querySelectorAll('[data-datemode]').forEach(function (b) {
    b.classList.toggle('on', b.getAttribute('data-datemode') === dateSheet.mode);
  });
  $('date-days-row').style.display = dateSheet.mode === 'days' ? 'flex' : 'none';
  $('date-days-num').textContent = dateSheet.days + ' 天';
  $('date-month-label').textContent = dateSheet.y + '年' + (dateSheet.m + 1) + '月';
  var todayStr = fmtDate(new Date());
  var first = new Date(dateSheet.y, dateSheet.m, 1);
  var dim = new Date(dateSheet.y, dateSheet.m + 1, 0).getDate();
  var lead = (first.getDay() + 6) % 7; /* 周一起始 */
  var wxData = (dateSheet.wxCity && typeof wxCalData !== 'undefined') ? wxCalData[dateSheet.wxCity] : null;
  var html = '<div class="date-cal-grid">' +
    ['一', '二', '三', '四', '五', '六', '日'].map(function (w) { return '<div class="date-cal-weekday">' + w + '</div>'; }).join('');
  for (var k = 0; k < lead; k++) html += '<div class="date-cal-day out-month"></div>';
  for (var d = 1; d <= dim; d++) {
    var ds = fmtDate(new Date(dateSheet.y, dateSheet.m, d));
    var cls = 'date-cal-day';
    if (ds < todayStr) cls += ' past';
    if (dateSheet.selStart && dateSheet.selEnd && ds >= dateSheet.selStart && ds <= dateSheet.selEnd) cls += ' in-range';
    if (ds === dateSheet.selStart) cls += ' is-start';
    if (ds === dateSheet.selEnd && dateSheet.selEnd !== dateSheet.selStart) cls += ' is-end';
    var w = wxData ? wxData[ds] : null;
    var hol = holidayNameFor(ds);
    html += '<div class="' + cls + '" data-date="' + ds + '"><span class="dnum">' + d + '</span>' +
      '<span class="wx">' + (w ? wxIconForDesc(w.desc) : '') + '</span>' +
      (hol ? '<span class="hol">' + hol + '</span>' : '<span class="hol"></span>') + '</div>';
  }
  html += '</div>';
  $('date-cal').innerHTML = html;
  $('date-cal').querySelectorAll('[data-date]').forEach(function (b) {
    b.addEventListener('click', function () {
      var ds = b.getAttribute('data-date');
      if (ds < todayStr) { toast('不能选过去的日期'); return; }
      if (dateSheet.mode === 'days') {
        dateSheet.selStart = ds;
        var sd = parseDate(ds);
        dateSheet.selEnd = fmtDate(new Date(sd.getFullYear(), sd.getMonth(), sd.getDate() + dateSheet.days - 1));
      } else {
        /* 具体日期模式：第一点只定出发日（selEnd=null 表示等返回日），第二点定返回日；
           已有完整范围时再点则重新开始选。 */
        if (!dateSheet.selStart || dateSheet.selEnd) {
          dateSheet.selStart = ds; dateSheet.selEnd = null;
        } else if (ds < dateSheet.selStart) {
          dateSheet.selStart = ds;
        } else {
          dateSheet.selEnd = ds;
        }
      }
      renderDatesSheet();
    });
  });
  var sum = $('date-summary');
  if (dateSheet.selStart && dateSheet.selEnd) {
    var n = dayList({ start: dateSheet.selStart, end: dateSheet.selEnd }).length;
    sum.textContent = fmtDateCN(dateSheet.selStart) + ' — ' + fmtDateCN(dateSheet.selEnd) + ' · 共 ' + n + ' 天';
  } else {
    sum.textContent = dateSheet.mode === 'days' ? '先点一天作为出发日期，再调天数。' : '先点出发日期，再点返回日期。';
  }
}
function saveDatesSheet() {
  if (!dateSheet || !dateSheet.selStart || !dateSheet.selEnd) { toast('请先选好日期'); return; }
  createFlow.start = dateSheet.selStart;
  createFlow.end = dateSheet.selEnd;
  closeSheet('sheet-dates');
  renderCreateFlow();
  toast('日期已选好');
}

/* ---------- 选点页 ---------- */
function pickCount() {
  if (!createFlow) return 0;
  var n = 0;
  Object.keys(createFlow.picked).forEach(function (c) { n += (createFlow.picked[c] || []).length; });
  Object.keys(createFlow.pickedFood).forEach(function (c) { n += (createFlow.pickedFood[c] || []).length; });
  return n;
}
function openPickPage() {
  if (!createFlow.cities.length) { toast('请先选择目的地'); return; }
  if (!createFlow.start || !createFlow.end) { toast('请先选择出行日期'); return; }
  createFlow.pickCity = createFlow.cities[0];
  createFlow.pickTab = 'spots';
  createFlow.previewTrip = null;
  createFlow.previewRoute = null;
  showView('view-pick');
  renderPickPage();
}
function pickSpotsFor(city) {
  var info = cityInfo(city);
  return info ? info.spots : genericSpots(city);
}
function renderPickPage() {
  if (!createFlow) return;
  if (!createFlow.pickCity || createFlow.cities.indexOf(createFlow.pickCity) === -1) {
    createFlow.pickCity = createFlow.cities[0] || '';
  }
  var city = createFlow.pickCity;
  $('pick-city-title').textContent = city ? city + ' · 选择地点' : '选择地点';
  $('pick-city-sub').textContent = createFlowDateText() + (createFlow.cities.length > 1 ? ' · ' + createFlow.cities.length + ' 个城市' : '');
  $('pick-city-chips').innerHTML = createFlow.cities.map(function (n) {
    return '<button class="pick-city-chip' + (n === city ? ' on' : '') + '" data-pickcity="' + esc(n) + '" type="button">' + esc(n) + '</button>';
  }).join('');
  $('pick-city-chips').querySelectorAll('[data-pickcity]').forEach(function (b) {
    b.addEventListener('click', function () {
      createFlow.pickCity = b.getAttribute('data-pickcity');
      renderPickPage();
    });
  });
  document.querySelectorAll('[data-picktab]').forEach(function (b) {
    b.classList.toggle('on', b.getAttribute('data-picktab') === createFlow.pickTab);
  });
  var list = $('pick-list');
  if (!city) { list.innerHTML = ''; return; }
  if (createFlow.pickTab === 'guide') {
    var extra = cityExtra(city);
    var guideHtml = '<div class="pick-guide">' + cityGuideHtml(city) + '</div>';
    var addHtml = '';
    if (extra && ((extra.foods && extra.foods.length) || (extra.checkins && extra.checkins.length))) {
      var rows = [];
      (extra.foods || []).forEach(function (f) { rows.push({ name: f[0], cat: '美食', note: f[1] + (f[2] ? ' · 常去：' + f[2] : '') }); });
      (extra.checkins || []).forEach(function (c) { rows.push({ name: c[0], cat: '景点', note: c[1] }); });
      addHtml = rows.map(function (r) {
        var on = (createFlow.pickedFood[city] || []).indexOf(r.name) > -1;
        return '<div class="pick-card">' + spotPhotoHtml(r.name, city, r.cat) +
          '<div class="pick-info"><b>' + esc(r.name) + '</b><p>' + esc(r.note) + '</p>' + spotRatingHtml(r.name, city) + '</div>' +
          '<div class="pick-btns">' +
          '<button class="wish-btn' + (isWishlisted(city, r.name) ? ' on' : '') + '" data-pickwish="' + esc(city) + '|' + esc(r.name) + '" type="button">' + (isWishlisted(city, r.name) ? '❤️' : '🤍') + '</button>' +
          '<button class="spot-toggle' + (on ? ' on' : '') + '" data-pickfood="' + esc(city) + '|' + esc(r.name) + '" type="button">' + (on ? '✓ 已选' : '＋ 加入') + '</button></div></div>';
      }).join('');
      addHtml = '<div class="dest-sec">攻略里的地方 · 点「＋ 加入」放进行程</div>' + addHtml;
    }
    list.innerHTML = guideHtml + addHtml;
  } else {
    var spots = pickSpotsFor(city);
    var picked = createFlow.picked[city] || [];
    list.innerHTML = spots.map(function (sp) {
      var on = picked.indexOf(sp[0]) > -1;
      var wished = isWishlisted(city, sp[0]);
      return '<div class="pick-card">' + spotPhotoHtml(sp[0], city, sp[3]) +
        '<div class="pick-info"><b data-pickdetail="' + esc(city) + '|' + esc(sp[0]) + '">' + esc(sp[0]) + '</b>' +
        '<p>' + esc(city) + ' · ' + esc(sp[5]) + ' · 建议游玩约' + sp[4] + '小时</p>' + spotRatingHtml(sp[0], city) + '</div>' +
        '<div class="pick-btns">' +
        '<button class="wish-btn' + (wished ? ' on' : '') + '" data-pickwish="' + esc(city) + '|' + esc(sp[0]) + '" type="button">' + (wished ? '❤️' : '🤍') + '</button>' +
        '<button class="spot-toggle' + (on ? ' on' : '') + '" data-pickspot="' + esc(city) + '|' + esc(sp[0]) + '" type="button">' + (on ? '✓ 已选' : '＋ 加入') + '</button></div></div>';
    }).join('');
  }
  list.querySelectorAll('[data-pickspot]').forEach(function (b) {
    b.addEventListener('click', function () {
      var parts = b.getAttribute('data-pickspot').split('|');
      var c = parts[0], name = parts.slice(1).join('|');
      var arr = createFlow.picked[c] || (createFlow.picked[c] = []);
      var i = arr.indexOf(name);
      if (i > -1) arr.splice(i, 1); else arr.push(name);
      renderPickPage();
    });
  });
  list.querySelectorAll('[data-pickfood]').forEach(function (b) {
    b.addEventListener('click', function () {
      var parts = b.getAttribute('data-pickfood').split('|');
      var c = parts[0], name = parts.slice(1).join('|');
      var arr = createFlow.pickedFood[c] || (createFlow.pickedFood[c] = []);
      var i = arr.indexOf(name);
      if (i > -1) arr.splice(i, 1); else arr.push(name);
      renderPickPage();
    });
  });
  list.querySelectorAll('[data-pickwish]').forEach(function (b) {
    b.addEventListener('click', function () {
      var parts = b.getAttribute('data-pickwish').split('|');
      toggleWishlist(parts[0], parts.slice(1).join('|'));
      renderPickPage();
    });
  });
  list.querySelectorAll('[data-pickdetail]').forEach(function (b) {
    b.addEventListener('click', function () {
      var parts = b.getAttribute('data-pickdetail').split('|');
      openSpotDetail(parts[0], parts.slice(1).join('|'));
    });
  });
  $('btn-pick-generate').textContent = '生成计划 (' + pickCount() + ')';
}

/* ---------- 方案生成（本地模板，与 aiGenerate 同一套聚类/分天逻辑） ---------- */
function buildPlannedStops(trip, pickedByCity, pickedFoodByCity) {
  var cities = tripCityList(trip);
  var days = dayList(trip);
  var TIMES = ['09:00', '11:00', '13:30', '16:00'];
  var stops = [];
  var dayIdx = 0;
  var dayOfCity = {};
  var cmap = dayCityMap(trip);
  Object.keys(cmap).forEach(function (d) { if (!dayOfCity[cmap[d].name]) dayOfCity[cmap[d].name] = d; });
  cities.forEach(function (c, ci) {
    var info = cityInfo(c.name);
    var all = info ? info.spots.slice() : genericSpots(c.name);
    var pickedNames = (pickedByCity && pickedByCity[c.name]) || null;
    var spots = all;
    if (pickedNames && pickedNames.length) {
      var pickedSpots = all.filter(function (sp) { return pickedNames.indexOf(sp[0]) > -1; });
      if (pickedSpots.length) spots = pickedSpots;
    }
    var usedSpots = new Set();
    for (var d = 0; d < c.days; d++) {
      if (dayIdx >= days.length) break;
      var date = days[dayIdx];
      var daySpots = clusterDaySpots(spots, usedSpots, info, c.days - d);
      daySpots.forEach(function (sp, i) {
        stops.push({
          id: uid(), date: date, time: TIMES[i] || '17:00', place: sp[0], cat: sp[3], no: '',
          note: sp[5] + '（建议游玩约' + sp[4] + '小时）', city: c.name, lat: sp[1], lng: sp[2]
        });
      });
      var items = stops.filter(function (s) { return s.date === date && !s.seg; });
      items.forEach(function (it, i) {
        if (i < items.length - 1 && it.lat && items[i + 1].lat) {
          it.transit = transitEstimate(it.lat, it.lng, items[i + 1].lat, items[i + 1].lng).text;
        }
      });
      if (ci < cities.length - 1 && d === c.days - 1) {
        var next = cityInfo(cities[ci + 1].name);
        var e = (info && next) ? interCityEstimate(info, next) : null;
        stops.push({
          id: uid(), date: date, time: '17:30', place: c.name + ' → ' + cities[ci + 1].name,
          cat: '交通', no: '', note: e ? e.mode + '约' + e.hours + '小时（估算，直线距离约' + Math.round(e.km) + '公里）' : '出发去下一站，提前查好班次（估算）',
          city: c.name, seg: true
        });
      }
      dayIdx++;
    }
    /* 攻略页挑中的美食 / 打卡：追加到该城市第一天（午餐、晚餐时段） */
    var foods = (pickedFoodByCity && pickedFoodByCity[c.name]) || [];
    if (foods.length) {
      var d0 = dayOfCity[c.name] || days[0];
      foods.forEach(function (nm, idx) {
        var extra2 = cityExtra(c.name);
        var isFood = extra2 && extra2.foods.some(function (f) { return f[0] === nm; });
        stops.push({ id: uid(), date: d0, time: idx % 2 === 0 ? '12:00' : '18:30', place: nm, cat: isFood ? '美食' : '景点', no: '', note: isFood ? '选点页挑中的美食' : '选点页挑中的打卡点', city: c.name });
      });
    }
  });
  return stops;
}
function openPreviewPage() {
  if (pickCount() === 0) { toast('请先选至少一个地点'); return; }
  var trip = createFlowTripBase();
  trip.stops = buildPlannedStops(trip, createFlow.picked, createFlow.pickedFood);
  trip.spotPick = {};
  Object.keys(createFlow.picked).forEach(function (c) { if (createFlow.picked[c].length) trip.spotPick[c] = createFlow.picked[c].slice(); });
  createFlow.previewTrip = trip;
  createFlow.previewDay = dayList(trip)[0];
  createFlow.previewRoute = null;
  showView('view-preview');
  renderPreviewPage();
}
function swapPreviewStops(idA, idB) {
  var t = createFlow.previewTrip; if (!t) return false;
  var a = (t.stops || []).filter(function (s) { return s.id === idA; })[0];
  var b = (t.stops || []).filter(function (s) { return s.id === idB; })[0];
  if (!a || !b || a.date !== b.date) return false;
  var tmp = a.time; a.time = b.time; b.time = tmp;
  clearDayLegs(t, a.date);
  createFlow.previewRoute = null;
  return true;
}
function renderPreviewPage() {
  if (!createFlow || !createFlow.previewTrip) {
    /* 已保存 / 流程已结束：回首页，不留一个空预览页 */
    showView('view-trips'); renderTrips();
    return;
  }
  var t = createFlow.previewTrip;
  var days = dayList(t);
  if (!createFlow.previewDay || days.indexOf(createFlow.previewDay) === -1) createFlow.previewDay = days[0];
  $('preview-title').textContent = tripDisplayName(t);
  $('preview-sub').textContent = tripDest(t) + ' · ' + fmtDateCN(t.start) + ' — ' + fmtDateCN(t.end) + ' · 共 ' + days.length + ' 天';
  $('preview-day-tabs').innerHTML = days.map(function (d, i) {
    return '<button class="day-tab' + (d === createFlow.previewDay ? ' on' : '') + '" data-pvday="' + d + '">D' + (i + 1) + ' ' + previewDayLabel(d) + '</button>';
  }).join('');
  $('preview-day-tabs').querySelectorAll('[data-pvday]').forEach(function (b) {
    b.addEventListener('click', function () {
      createFlow.previewDay = b.getAttribute('data-pvday');
      createFlow.previewRoute = null;
      renderPreviewPage();
    });
  });
  var dayStops = (t.stops || []).filter(function (s) { return s.date === createFlow.previewDay; })
    .sort(function (a, b) { return (a.time || '').localeCompare(b.time || ''); });
  var daySpots = dayStops.filter(function (s) { return !s.seg; });
  $('btn-preview-route').style.display = daySpots.length >= 2 ? '' : 'none';
  var rp = createFlow.previewRoute;
  var resEl = $('preview-route-result');
  if (rp && rp.date === createFlow.previewDay) { resEl.innerHTML = rp.text; resEl.style.display = 'block'; }
  else { resEl.style.display = 'none'; resEl.innerHTML = ''; }
  var dc = dayCityMap(t)[createFlow.previewDay];
  var html = dc ? '<div class="day-city">📍 ' + esc(dc.name) + ' · 在本城市第 ' + dc.dayInCity + ' 天 / 共 ' + dc.cityDays + ' 天</div>' : '';
  if (!dayStops.length) {
    html += '<div class="preview-empty">这一天还没有安排<br>回选点页多挑几个地点，或直接创建空白计划</div>';
  }
  dayStops.forEach(function (s, idx) {
    var posInDay = s.seg ? -1 : daySpots.indexOf(s);
    if (s.seg) {
      var icon = (s.note || '').indexOf('飞机') > -1 ? '✈️' : '🚄';
      html += '<div class="stop seg"><span class="time">' + esc(s.time || '') + '</span>' +
        '<h4>' + icon + ' ' + esc(s.place) + '</h4>' +
        (s.note ? '<div class="note">' + esc(s.note) + '</div>' : '') +
        '<div class="meta"><span class="tag">交通</span></div></div>';
    } else {
      html += '<div class="stop" draggable="true" data-pvstop="' + s.id + '">' +
        '<span class="time">' + esc(s.time || '') + '</span>' +
        '<h4>' + (CAT_ICON[s.cat] || '📌') + ' ' + esc(s.place) + '</h4>' +
        (s.note ? '<div class="note">' + esc(s.note) + '</div>' : '') +
        '<div class="meta"><span class="tag">' + esc(s.cat) + '</span>' +
        '<span class="stop-actions">' +
        '<button class="move-btn" data-pvmoveup="' + s.id + '" title="上移一位"' + (posInDay <= 0 ? ' disabled' : '') + '>↑</button>' +
        '<button class="move-btn" data-pvmovedown="' + s.id + '" title="下移一位"' + (posInDay >= daySpots.length - 1 ? ' disabled' : '') + '>↓</button>' +
        '<button class="mini-btn" data-pvdel="' + s.id + '" title="从方案里去掉">🗑️</button>' +
        '</span></div></div>';
    }
    if (s.legKm != null) {
      html += '<div class="route-leg">🧭 到下一站约 ' + Number(s.legKm).toFixed(1) + ' 公里（直线距离估算）</div>';
    } else if (s.transit) {
      html += '<div class="transit-line">🚇 到下一站 ' + esc(s.transit) + '</div>';
    }
  });
  var box = $('preview-list');
  box.innerHTML = html;
  /* 拖拽排序：拖到目标卡片上即互换时间（行程按时间排序，换时间即换顺序）；手机端用 ↑ ↓ 同样可调 */
  var dragId = null;
  box.querySelectorAll('[data-pvstop]').forEach(function (card) {
    card.addEventListener('dragstart', function (e) {
      dragId = card.getAttribute('data-pvstop');
      card.classList.add('dragging');
      try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); } catch (err) {}
    });
    card.addEventListener('dragend', function () {
      dragId = null;
      box.querySelectorAll('.dragging,.drag-over').forEach(function (el) { el.classList.remove('dragging'); el.classList.remove('drag-over'); });
    });
    card.addEventListener('dragover', function (e) {
      e.preventDefault();
      card.classList.add('drag-over');
      try { e.dataTransfer.dropEffect = 'move'; } catch (err) {}
    });
    card.addEventListener('dragleave', function () { card.classList.remove('drag-over'); });
    card.addEventListener('drop', function (e) {
      e.preventDefault();
      var targetId = card.getAttribute('data-pvstop');
      var from = dragId || (e.dataTransfer ? e.dataTransfer.getData('text/plain') : null);
      if (from && targetId && from !== targetId && swapPreviewStops(from, targetId)) {
        renderPreviewPage();
        toast('顺序已调整');
      }
    });
  });
  box.querySelectorAll('[data-pvmoveup]').forEach(function (b) {
    b.addEventListener('click', function () {
      var id = b.getAttribute('data-pvmoveup');
      var list = daySpots.map(function (s) { return s.id; });
      var i = list.indexOf(id);
      if (i > 0 && swapPreviewStops(id, list[i - 1])) renderPreviewPage();
    });
  });
  box.querySelectorAll('[data-pvmovedown]').forEach(function (b) {
    b.addEventListener('click', function () {
      var id = b.getAttribute('data-pvmovedown');
      var list = daySpots.map(function (s) { return s.id; });
      var i = list.indexOf(id);
      if (i > -1 && i < list.length - 1 && swapPreviewStops(id, list[i + 1])) renderPreviewPage();
    });
  });
  box.querySelectorAll('[data-pvdel]').forEach(function (b) {
    b.addEventListener('click', function () {
      var id = b.getAttribute('data-pvdel');
      createFlow.previewTrip.stops = (createFlow.previewTrip.stops || []).filter(function (s) { return s.id !== id; });
      clearDayLegs(createFlow.previewTrip, createFlow.previewDay);
      createFlow.previewRoute = null;
      renderPreviewPage();
      toast('已从方案里去掉');
    });
  });
}
function savePreviewTrip() {
  if (!createFlow || !createFlow.previewTrip) { toast('没有可保存的方案'); return; }
  var trip = createFlow.previewTrip;
  store.trips.unshift(trip);
  saveStore();
  createFlow.previewTrip = null;
  toast('行程已保存');
  openTrip(trip.id);
}

/* ---------- v1.3.6 事件绑定 ---------- */
function bindCreateFlow() {
  $('btn-create-back').addEventListener('click', handleBackButton);
  $('cf-dest-box').addEventListener('click', openDestSheet);
  $('cf-dates-box').addEventListener('click', openDatesSheet);
  $('btn-cf-blank').addEventListener('click', createBlankTripFromFlow);
  $('btn-cf-plan').addEventListener('click', openPickPage);
  $('dest-search').addEventListener('input', function () { destSheet.q = $('dest-search').value; renderDestSheet(); });
  document.querySelectorAll('[data-desttab]').forEach(function (b) {
    b.addEventListener('click', function () { destSheet.tab = b.getAttribute('data-desttab'); renderDestSheet(); });
  });
  $('btn-dest-done').addEventListener('click', function () { closeSheet('sheet-dest'); renderCreateFlow(); });
  document.querySelectorAll('[data-datemode]').forEach(function (b) {
    b.addEventListener('click', function () { dateSheet.mode = b.getAttribute('data-datemode'); renderDatesSheet(); });
  });
  $('btn-date-prev').addEventListener('click', function () {
    if (!dateSheet) return;
    var d = new Date(dateSheet.y, dateSheet.m - 1, 1);
    dateSheet.y = d.getFullYear(); dateSheet.m = d.getMonth();
    renderDatesSheet();
  });
  $('btn-date-next').addEventListener('click', function () {
    if (!dateSheet) return;
    var d = new Date(dateSheet.y, dateSheet.m + 1, 1);
    dateSheet.y = d.getFullYear(); dateSheet.m = d.getMonth();
    renderDatesSheet();
  });
  $('btn-days-dec').addEventListener('click', function () {
    if (!dateSheet) return;
    dateSheet.days = Math.max(1, dateSheet.days - 1);
    if (dateSheet.selStart) {
      var sd = parseDate(dateSheet.selStart);
      dateSheet.selEnd = fmtDate(new Date(sd.getFullYear(), sd.getMonth(), sd.getDate() + dateSheet.days - 1));
    }
    renderDatesSheet();
  });
  $('btn-days-inc').addEventListener('click', function () {
    if (!dateSheet) return;
    dateSheet.days = Math.min(30, dateSheet.days + 1);
    if (dateSheet.selStart) {
      var sd = parseDate(dateSheet.selStart);
      dateSheet.selEnd = fmtDate(new Date(sd.getFullYear(), sd.getMonth(), sd.getDate() + dateSheet.days - 1));
    }
    renderDatesSheet();
  });
  $('btn-dates-cancel').addEventListener('click', function () { closeSheet('sheet-dates'); });
  $('btn-dates-save').addEventListener('click', saveDatesSheet);
  $('btn-pick-back').addEventListener('click', handleBackButton);
  document.querySelectorAll('[data-picktab]').forEach(function (b) {
    b.addEventListener('click', function () { createFlow.pickTab = b.getAttribute('data-picktab'); renderPickPage(); });
  });
  $('btn-pick-blank').addEventListener('click', createBlankTripFromFlow);
  $('btn-pick-generate').addEventListener('click', openPreviewPage);
  $('btn-preview-back').addEventListener('click', handleBackButton);
  $('btn-preview-route').addEventListener('click', function () {
    var t = createFlow.previewTrip; if (!t) return;
    var res = applyOptimalRoute(t, createFlow.previewDay);
    if (!res) { toast('能规划的地点不足 2 个'); return; }
    var names = res.order.map(function (id) {
      var s = (t.stops || []).filter(function (x) { return x.id === id; })[0];
      return s ? s.place : '';
    }).filter(Boolean);
    createFlow.previewRoute = {
      date: createFlow.previewDay,
      text: '已按最近距离排好顺序：<b>' + esc(names.join(' → ')) + '</b>，全程约 <b>' + res.totalKm.toFixed(1) + ' 公里</b>（直线距离估算' + (res.usedCityCenter ? '；部分地点无精确坐标，用城市中心估算' : '') + '）。拖拽卡片或点 ↑ ↓ 可再手动调整顺序。'
    };
    renderPreviewPage();
    toast('已按最优路线排好顺序');
  });
  $('btn-preview-blank').addEventListener('click', createBlankTripFromFlow);
  $('btn-preview-save').addEventListener('click', savePreviewTrip);
}

/* ---------- 启动 ---------- */
initStatusBar();
initBackButton(); /* v1.3.2：接管 Android 系统返回键（插件缺失时静默跳过） */
bind();
renderTrips();
