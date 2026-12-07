# 旅行 App v1.3.3 天气源调研报告（国内免 key 免费接口）

- 调研时间：2026-12-07 18:15–18:45（北京时间）
- 测试环境：云端 VM 出站网络（curl 实测；见文末“环境偏差说明”）
- 结论先行：**可用回退链 = uapis.cn（主）→ 中国天气网 weather.com.cn（备）→ 本地 CLIMATE 气候参考（最后兜底）**。vvhan / itboy 在本机无法验证，不入选；60s 因广州、深圳查不到而降级为不推荐。
- 本文件只做调研，不含任何 API key / token；未改动任何代码；未注册任何账号。

## 1. 实测结果总表

| 候选源 | 请求方式 | 北京 | 广州 | 7 日逐日预报 | 城市查询方式 | 结论 |
|---|---|---|---|---|---|---|
| **uapis.cn（UApiPro）** | `GET /api/v1/misc/weather?city=名&forecast=true&extended=true` | 200，2.88s / 3.92s（两次） | 200，2.59s / 2.03s（两次） | ✅ 7 天，`forecast[]` 含 date/week/temp_max/temp_min/weather_day/weather_night | 城市名直查（中文名或 adcode） | ✅ **主源** |
| **中国天气网 weather.com.cn** | `d1.weather.com.cn/dingzhi/{code}.html`（当日）+ `www.weather.com.cn/weather/{code}.shtml`（7 日页，解析 `hour3data`） | 200，dingzhi 2.14s/2.92s；7 日页 2.45s/2.41s | 200，dingzhi 1.91s/2.41s；7 日页 3.10s | ✅ 7 日（逐 3 小时 slots 推导逐日高低/天气） | 需 9 位城市代码（`city.js`，3221 条；45 重点城市映射见 §4） | ✅ **备源** |
| **60s.viki.moe（腾讯天气数据）** | `GET /v2/weather/forecast?query=名` | 200，~1.6–1.9s | ❌ 404「未找到城市: 广州」 | ⚠️ 有 7 天但首条是昨天（见 §2.3） | `query` 参数（`city` 参数被忽略，恒返回北京） | ❌ 不推荐（广州、深圳查不到） |
| **vvhan（韩小韩 API）** | `GET https://api.vvhan.com/api/weather?city=名` | 000（5 次尝试均空回复） | 000 | 未验证 | 城市名直查（据公开资料） | ⏸️ 本机无法验证，不入选 |
| **itboy** | `https://www.itboy.net/` 及其天气 API | 000 / 代理 404 | 未验证 | 未验证 | 未知 | ⏸️ 未找到可用天气接口，不入选 |
| **tianqiapi.com v1** | `GET https://www.tianqiapi.com/api/?version=v1&city=名` | 000（两次，均 ~10.6s 超时） | 未测 | 未验证 | 城市名直查（旧版） | ❌ 排除（现行文档已要求 appid/appsecret） |
| **api.oioweb.cn（教书先生）** | `GET /api/weather?city=名` | 000（两次） | 未测 | 未验证 | 未知 | ❌ 排除 |
| **api.asilu.com/weather_v2/** | `GET /weather_v2/?city=名` | 301 → 返回 `{"url":"/weather/weather"}`，无可用数据 | 未测 | 无 | 未知 | ❌ 排除 |

> 注：除 uapis.cn 与 weather.com.cn 外，其余源在本机失败的原因可能是 VM 出站网络过滤（见 §5），不能直接断定服务已死；但 v1.3.3 不能依赖未经验证的源。

## 2. 各源实测详情

### 2.1 uapis.cn（UApiPro）—— 主源 ✅

- 完整 URL：`https://uapis.cn/api/v1/misc/weather?city=%E5%8C%97%E4%BA%AC&forecast=true&extended=true`
  （广州把 `city` 换成 `%E5%B9%BF%E5%B7%9E`）
- 实测：北京 200（2.88s、3.92s），广州 200（2.59s、2.03s）；两次返回的 `forecast` 内容完全一致（服务端有缓存，`X-Cache-Status: HIT`）。
- 返回结构（顶层字段）：`province, city, adcode, weather, weather_icon, temperature, wind_direction, wind_power, humidity, report_time, temp_max, temp_min, forecast[], feels_like, visibility, pressure, uv, aqi, aqi_level, aqi_category, aqi_primary, air_pollutants, precipitation, cloud`
- `forecast[]` 共 7 条，日期 2026-12-07…2026-12-13，每条含 `date, week, temp_max, temp_min, weather_day, weather_night, wind_dir_day, wind_dir_night, wind_scale_day, wind_scale_night, humidity, precip, pop, cloud, uv_index, sunrise, sunset`。
- 实测值（与中国天气网交叉核对一致）：北京 2026-12-07 阴 2/−5℃；广州 雷阵雨 26/23℃。
- 城市查询：中文城市名直查即可（`city=北京` / `city=广州`），也可传 adcode（如北京 `110000`、广州 `440100`，响应里会回显 `adcode`）；文档称覆盖国内 3000+ 城市（省/市/区县级）；不传城市则按 IP 自动定位。
- 免费额度（响应头实测 + 官方文档）：**无需注册、无 key**；匿名访客每月 1500 credits，天气接口每次 2 credits → **约 750 次天气调用/月/访客**；响应头：`Ratelimit-Policy: "ip-daily";q=2000, "visitor-rate";q=4;w=1, "visitor-quota";q=1500;uapi-unit="credits";w=2678400`（2678400 秒 = 31 天）。另有 IP 级每日 2000 次上限。
- 风险提示：
  - 额度按访客/IP 计：手机运营商出口 IP 是多人共享的，`ip-daily` 2000 次/天存在被他人耗尽的可能——这正是需要 weather.com.cn 做备源的原因。
  - UApiPro 是 2025-06-25 上线的第三方聚合平台（100+ 接口），长期稳定性未知；文档自述“部分端点在某些地区可能不可用”。
  - App 内已有 `weatherCache` 按城市+日期缓存，配合缓存后调用量很小（一次 7 日行程 ≈ 7 次调用 = 14 credits），750 次/月对单个用户绰绰有余。

### 2.2 中国天气网 weather.com.cn（官方数据）—— 备源 ✅

两个端点配合使用（均无需 key，但属未公开接口，需带 UA + Referer）：

**（a）当日实况/预报 — `d1.weather.com.cn/dingzhi/{9位代码}.html`**
- 示例：`https://d1.weather.com.cn/dingzhi/101010100.html`（北京）、`.../101280101.html`（广州）
- 实测：北京 200（2.92s、2.14s），广州 200（1.91s、2.41s）；两次结果一致。
- 返回：JSONP，`var cityDZ101010100 ={"weatherinfo":{"city":"101010100","cityname":"北京","fctime":"202612071800","temp":"2℃","tempn":"-5℃","weather":"阴转多云","weathercode":"d2","weathercoden":"n1","wd":"北风转东北风","ws":"3-4级转<3级"}};var alarmDZ101010100 ={"w":[]}`（广州：26℃/23℃，中雨转多云）。
- 只含当日（`temp` 白天高温、`tempn` 夜间低温、`weather` 白天天气、`weathercode` 天气码），另有 `alarmDZ` 预警数组。**不能单独满足 7 日需求**，需配合（b）。
- 另有实时接口 `d1.weather.com.cn/sk_2d/{代码}.html`（200，1.66s，`var dataSK={...temp, WD, WS, SD, aqi...}`，仅实况）和 `www.weather.com.cn/data/sk/{代码}.html`（200，2.55s），备用参考。

**（b）7 日页 — `www.weather.com.cn/weather/{9位代码}.shtml`**
- 实测：北京 200（2.45s、2.41s，约 85KB），广州 200（3.10s，约 86KB）；两次均含 `hour3data` 与 7 日标题（7日今天…13日周日）。
- 解析方式：页面内嵌 `var hour3data={"1d":[...8 条...], "23d":[[...8 条...],[...8 条...]], "7d":[[...],[...]...]}`，每条格式 `"07日23时,n01,多云,-2℃,北风,<3级,0"`（时间、天气码、天气、温度、风向、风力、降水概率）。覆盖 7 日→14 日逐 3 小时数据；**逐日最高/最低温 = 当日各时段温度的最大/最小值；白天天气取白天时段出现最多的天气**。
- 城市代码：必须用 9 位代码。代码表 `https://j.i8tq.com/weather2020/search/city.js`（实测 200，2.56s，382KB，`var city_data = {...}`，省→市→区县三级嵌套，每条 `{"AREAID":"101010100","NAMECN":"北京"}`，共 3221 条）。45 个重点城市映射见 §4；实现时建议把 45 城代码静态内嵌，县城等非重点城市走 uapis.cn 城市名直查。
- 风险：这是页面抓取而非正式 API，`hour3data` 结构可能随官网改版而变化；需带 `User-Agent: Mozilla/5.0` 与 `Referer: https://www.weather.com.cn/` 请求头；单城市 7 日需一次约 85KB 页面请求。

### 2.3 60s.viki.moe（60s API，数据来自腾讯天气）—— 不推荐 ❌

- 正确参数是 `query`，不是 `city`：`https://60s.viki.moe/v2/weather/forecast?query=%E4%B8%8A%E6%B5%B7`
  - `?city=广州` 会返回 200 但内容恒为北京（北京、广州两次返回字节完全相同，`location.name` 均为“北京北京”）——**`city` 参数被服务端忽略，切勿使用**。
- `?query=` 实测：北京 200，上海 200（雾 20/10℃，与北京数据不同，确为分城数据），成都 200；但 **广州、深圳、广州市、上海市、广东省广州市、shanghai 全部返回 404 `{"code":404,"data":{"error":"未找到城市: 广州。请检查城市名称拼写是否正确"}}`**。广州是 App 的重点城市之一，城市覆盖存在硬缺口，无法作为通用回退源。
- 结构（可用的城市）：`{code, message, data:{location:{name, province, city, county}, hourly_forecast[48], daily_forecast[7], sunrise_sunset[7]}}`；`daily_forecast[]` 每条含 `date, day_condition, day_condition_code, night_condition, night_condition_code, max_temperature, min_temperature, day_wind_direction, day_wind_power, night_wind_direction, night_wind_power, aqi, aqi_level, air_quality`。
- **日期偏移陷阱**：`daily_forecast[0].date` 是昨天（2026-12-06），今天是下标 1；7 条覆盖昨天…+5 天。直接取下标 0 会把昨天当今天。
- 结论：不进回退链。如实现组坚持加第三源，它只能作为“仅限其支持城市”的补充，且必须先做城市白名单校验。

### 2.4 vvhan（韩小韩 API）—— 本机无法验证 ⏸️

- 接口（据公开资料）：`https://api.vvhan.com/api/weather?city=北京`，城市名直查，免 key；多篇教程称返回 `{success, city, data:{date, week, type, low, high, fengxiang, fengli, night:{...}}, forecast:[...], air:{aqi, aqi_name}, tip}`，含 7 日 `forecast`。
- 实测：5 次尝试全部失败——TLS 握手后服务端返回空回复（`Empty reply from server`，HTTP 000，0.25–0.66s）；换 HTTP/1.1、换 UA、直连解析 IP（`http://198.18.151.194` + Host 头）均失败。
- 关键线索：本机 DNS 把 `api.vvhan.com` 解析到 `198.18.151.194`（198.18.0.0/15 是 CGNAT/基准测试保留段），而正常能访问的 weather.com.cn / uapis.cn / 60s 均不在该段——**很可能是本 VM 出站网络对该域名做了拦截/代理**，不能据此判定 vvhan 服务已死。
- 处理：不入选 v1.3.3 回退链；**需在用户手机（国内网络）或国内服务器上复测一次**才能定论。

### 2.5 itboy —— 未找到可用天气接口 ⏸️

- 多次搜索均未找到 itboy.net 的天气 API 端口/文档；`https://www.itboy.net/` 本机 curl 返回 000（HTTPS）/ 代理 404（HTTP，openresty），浏览器抓取亦报 DNS/连接失败；`api.itboy.net` 同样 000。
- 结论：无法证实存在可用的 itboy 免 key 天气接口，不入选。如用户能提供具体接口地址，可再测。

### 2.6 其他已排除

- **tianqiapi.com v1**：`https://www.tianqiapi.com/api/?version=v1&city=北京` 两次均 ~10.6s 超时（HTTP 000）；其现行文档（v62）已要求 `appid`/`appsecret`，旧免费版已不可用。
- **api.oioweb.cn**：`https://api.oioweb.cn/api/weather?city=北京` 两次均 HTTP 000。
- **api.asilu.com**：`https://api.asilu.com/weather_v2/?city=北京` 返回 301，跳转后仅得 `{"url":"/weather/weather"}`，无可用数据。

## 3. 推荐回退链（v1.3.3 实现建议）

```
loadDayWeather(city, dateStr)
  ① uapis.cn：GET /api/v1/misc/weather?city={城市名}&forecast=true
     → forecast[] 中找 date == dateStr，取 temp_max/temp_min/weather_day
     → 一次调用拿全 7 天，建议按城市缓存整份 forecast（App 已有 weatherCache 机制可复用）
  ② 中国天气网：dingzhi/{code}.html（仅 dateStr == 今天时可用）
     或 7 日页 weather/{code}.html 解析 hour3data（任意日期）
     → 需 45 城代码表（§4）；非 45 城跳过本级
  ③ 本地 CLIMATE 气候参考（App 已有，标注“气候参考，非实时预报”）
  全部失败 → 显示“天气暂不可用”+ 重试按钮（App 已有逻辑）
```

- **删除原境外链**：按用户要求，Open-Meteo → wttr.in → 7timer 全部下线（含 `geocoding-api.open-meteo.com` 的城市坐标查询，App 城市库已有经纬度，不再需要）。
- 每个源 8 秒超时（沿用现有 `WX_TIMEOUT_MS`）；uapis.cn 失败时（额度耗尽会返回限流错误）立即走 ②。
- 在界面来源标注中新增 `uapis.cn` / `中国天气网`（现有 `WX_SOURCE_LABEL` 需同步加两项）。
- 注意：uapis.cn 的 `weather_day` 是白天天气、`weather_night` 是夜间天气；App 现有字段是单 `desc`，建议白天用 `weather_day`，夜间低温配 `temp_min`（与现有 `hi/lo/desc` 结构兼容）。
- 60s 不进链（§2.3）；vvhan 待国内网络复测后再议（§2.4）。

## 4. 城市编码获取方式（中国天气网备源用）

- 代码表：`https://j.i8tq.com/weather2020/search/city.js`（实测 200，382KB，`var city_data = {...}`，34 个省级行政区，3221 条区县，结构 省→市→区县→`{"AREAID":"9位代码","NAMECN":"中文名"}`）。
- 获取方法：下载一次，用 JSON 解析（去掉 `var city_data = ` 前缀即为合法 JSON）；按“省→市名→区县名”三级定位，取区县名与市名相同的那条（市辖区条目）即为该市代码。**注意同名区县陷阱**：直接全文搜索市名会误匹配到其他省的同名区（如“西安”首次出现是 101050311，实为外省西安区；正确值是陕西西安 101110101；“大同”同理 101050910→101100201）。下表已用三级定位逐一核验，45/45 无缺失。
- 45 个重点城市代码表（城市名 → weather.com.cn AREAID）：

| 城市 | 代码 | 城市 | 代码 | 城市 | 代码 |
|---|---|---|---|---|---|
| 北京 | 101010100 | 上海 | 101020100 | 广州 | 101280101 |
| 深圳 | 101280601 | 成都 | 101270101 | 重庆 | 101040100 |
| 西安 | 101110101 | 杭州 | 101210101 | 南京 | 101190101 |
| 武汉 | 101200101 | 长沙 | 101250101 | 昆明 | 101290101 |
| 大理 | 101290201 | 丽江 | 101291401 | 厦门 | 101230201 |
| 青岛 | 101120201 | 天津 | 101030100 | 苏州 | 101190401 |
| 香港 | 101320101 | 澳门 | 101330101 | 三亚 | 101310201 |
| 哈尔滨 | 101050101 | 沈阳 | 101070101 | 济南 | 101120101 |
| 郑州 | 101180101 | 福州 | 101230101 | 南昌 | 101240101 |
| 贵阳 | 101260101 | 兰州 | 101160101 | 乌鲁木齐 | 101130101 |
| 宁波 | 101210401 | 无锡 | 101190201 | 扬州 | 101190601 |
| 泉州 | 101230501 | 桂林 | 101300501 | 张家界 | 101251101 |
| 洛阳 | 101180901 | 烟台 | 101120501 | 拉萨 | 101140101 |
| 西宁 | 101150101 | 呼和浩特 | 101080101 | 大同 | 101100201 |
| 延安 | 101110300 | 嘉兴 | 101210301 | 黄山 | 101221001 |

- 重点城市名单来源：App 城市库 `tools/rich30.js`（30 城）+ `tools/gen-cities.js` 的 `NEW_RICH`（15 城），合计 45 城，与 `www/cities.js` 注释一致。
- 非重点城市（App 城市库共 1745 个地名，含县城）：无需代码表——uapis.cn 支持城市名直查，备源跳过即可；如坚持全量覆盖，可把整份 `city.js`（382KB）随包内置或首次启动时下载一次。

## 5. 环境偏差说明（重要）

- 本次全部 curl 测试均在云端 VM 上完成。vvhan、itboy、tianqiapi、oioweb 在本机失败，但其域名在本机 DNS 下解析到 `198.18.151.x`（保留段），而成功的三个源解析正常——**失败很可能源于本 VM 的出站网络过滤，而非服务本身下线**。结论“不入选”仅针对 v1.3.3 的本次实现；vvhan 尤其值得在用户手机（国内网络）上复测一次，如复测通过可作为第三源候补。
- weather.com.cn 的 `hour3data` 解析与 uapis.cn 的额度策略均以 2026-12-07 实测为准；uapis.cn 为第三方小平台，weather.com.cn 页面结构可能改版——实现组上线后应在真机上回归一次，并保留 CLIMATE 兜底。

## 6. 备选方案（需用户注册 key，未注册，仅记录）

如两个免 key 国内源日后都不可靠，再考虑以下需注册的方案（**不要把 key 写进 App 代码/APK，客户端 key 可被反编译提取；正确做法是自建服务端代理或接受泄露风险后由用户自行决定**）：

- **和风天气（QWeather）免费开发版**：需注册账号、创建项目，得专属 API Host（形如 `xxx.qweatherapi.com`）+ Key；免费版约 1000 次/天（API KEY 方式；官方公告自 2027-02-01 起 KEY 限流 1000 次/天，JWT 认证不限量）；7 天预报接口 `GET /v7/weather/7d?location={城市ID}&key=...`，城市 ID 需先调 GeoAPI（`geoapi.qweather.com/v2/city/lookup?location=城市名`）查询（和风城市 ID 沿用与中国天气网相同的 9 位代码体系，如北京 101010100，但仍建议以 GeoAPI 返回为准）。数据质量与稳定性是国内第一梯队。
- **彩云天气**：同样需注册 key、按量计费（有免费额度），分钟级降水是其特色；未实测，仅作备选记录。

## 附录：实测 curl 命令（供复现）

```bash
# uapis.cn（主源）
curl -s "https://uapis.cn/api/v1/misc/weather?city=%E5%8C%97%E4%BA%AC&forecast=true&extended=true"
curl -s "https://uapis.cn/api/v1/misc/weather?city=%E5%B9%BF%E5%B7%9E&forecast=true&extended=true"

# 中国天气网当日
curl -s -A "Mozilla/5.0" -H "Referer: https://www.weather.com.cn/" \
  "https://d1.weather.com.cn/dingzhi/101010100.html"   # 北京；广州用 101280101
# 中国天气网 7 日页（解析 var hour3data）
curl -s -A "Mozilla/5.0" -H "Referer: https://www.weather.com.cn/" \
  "https://www.weather.com.cn/weather/101010100.shtml"

# 城市代码表
curl -s -A "Mozilla/5.0" "https://j.i8tq.com/weather2020/search/city.js"

# 60s（不推荐，仅记录）
curl -s "https://60s.viki.moe/v2/weather/forecast?query=%E5%8C%97%E4%BA%AC"

# vvhan（本机失败，待国内网络复测）
curl -s "https://api.vvhan.com/api/weather?city=%E5%8C%97%E4%BA%AC"
```
