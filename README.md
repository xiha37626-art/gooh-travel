# 旅行行程规划（Gooh旅记风格）

一个移动端优先的旅行行程规划 App，参考 Gooh旅记的核心功能：
建旅行 → 按天排地点 → 记账 → 行李清单，另带本地模板 AI 生成行程和订单解析。

> 注意：这不是 Gooh旅记官方 App，是一个功能相似的独立实现，
> 名字、图标和界面均为重新设计。

## 功能

- **我的旅行**：新建 / 删除旅行（目的地、出发 / 返回日期、人数、封面颜色）。
- **行程**：日期范围自动生成 D1、D2……时间线；每条地点可填时间、分类
  （景点 / 美食 / 交通 / 住宿 / 其他）、车次或航班号（大号字体突出显示）、备注。
- **记账**：记每一笔花费，自动算总额、人均、日均和分类占比。
- **行李**：按证件 / 衣物 / 电子 / 洗漱 / 其他分组的清单，勾选进度，
  一键加入常用清单。
- **AI 生成行程**：本地模板生成，不联网、不调用任何服务器。
  内置重庆、成都、上海、北京、西安、杭州、大理、广州 8 个城市的
  行程模板（外加通用模板），按节奏（休闲 / 常规 / 特种兵）和偏好
  （多看景点 / 多吃美食）调整，生成后可逐条修改。
- **导入订单**：粘贴火车票 / 机票订单文字，自动识别车次（如 D8662）、
  航班号、时间（HH:MM）和城市，预览勾选后加入指定日期。
- **笔记转行程**：粘贴旅游攻略，按“第 X 天”分段提取地点，生成行程条目。

所有数据保存在手机本地（localStorage），首次打开没有任何预置的假行程。

## 技术栈

- 前端：原生 HTML + CSS + JavaScript（`www/`，无构建步骤）
- 移动端包装：[Capacitor 7](https://capacitorjs.com/)（`com.gooh.travel`）
- Android：Capacitor 生成的原生工程在 `android/` 目录

## 本地运行

```bash
npm install
npx cap sync android
```

然后用 Android Studio 打开 `android/` 目录运行，或连接手机调试。
直接在浏览器里打开 `www/index.html` 也能使用全部功能（数据存在浏览器本地）。

## GitHub Actions 自动构建 APK

仓库里已配好 `.github/workflows/build-apk.yml`：

1. 推送代码到 `main` 分支（或在 Actions 页面手动触发）。
2. 工作流自动安装 Node 20、JDK 17 和 Android SDK。
3. 依次执行 `npm ci` → `npx cap sync android` → `./gradlew assembleDebug`。
4. 构建产物 `app-debug.apk` 作为 Actions artifact 上传。

## 安装 APK 到手机

1. 打开仓库的 **Actions** 页面，找到最近一次成功的运行记录。
2. 下载 **app-debug** 附件，解压得到 `app-debug.apk`。
3. 把 APK 传到手机并点击安装（需允许“安装未知来源应用”）。
4. 首次打开是空的，从“新建旅行”开始用。

## 注意事项

- 这是 debug 包，仅用于自己试用；正式上架应用商店需要 release 签名包。
- TypeScript 锁定在 5.8.3：Capacitor 7 的 CLI 无法读取 TypeScript 7
  的 `capacitor.config.ts`，不要升级到 7.x。
- 数据只存在本机，换手机或卸载 App 后数据会丢失；重要行程请自行备份。
