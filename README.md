# kiln-log · 柴烧窑温录

[English](#english)

一款在柴窑边单手操作的中文记录工具。用 Vue 3、TypeScript 和 Vite 开发，静态文件即可运行。无需账号、后端或追踪服务。

## 窑边怎么用

1. 填入烧制名称和日期，点「开始记录」。首页按最近记录时间排列历次烧制，可查看、继续记录或确认删除。
2. 点窑温读数打开大数字键盘，或选常用温度。±10、±50 从输入值开始调整，输入为空时沿用上次温度，首次从 0 开始。点「记录温度」保存 0–2000 °C 的整数读数。
3. 添柴、闸板开关、风机关闭或 1–5 档均单击记一笔，不要求先输入温度。每笔按设备时间记录。看到「已保存」后再离开页面。
4. 温度曲线按新建烧制后的经过时间绘制，可选另一窑叠加对比。两次测温之间的动作标在连线上，区间外标在时间轴上。动作标记不代表测温值。
5. CSV 包含本次所有事件、当地日期时间和毫秒时间戳。PNG 长图包含完整曲线、所选对比曲线及最近 18 笔记录。支持文件分享的设备可直接分享，否则可保存图片。

## 本地运行

建议使用 Node.js 22.12+ 和 npm。在项目根目录执行以下命令。

```sh
npm ci
npm run dev
```

打开终端显示的本地地址。开发模式下不注册 Service Worker。要在本机体验生产版本的离线功能，可运行以下命令。

```sh
npm run build
npm run preview
```

构建输出位于 `dist/`。使用 localhost 或 HTTPS，在有网络时首次打开，等 Service Worker 完成缓存后再断网。仅有安装图标并不保证缓存已完成。

## 数据与隐私

- 记录写入当前浏览器、当前站点来源下的 IndexedDB 数据库 `kiln-log`，对象仓库为 `firings`。名称和日期是烧制信息，事件时间取自实际操作时的设备时钟。已提交的数据可在刷新后读取。
- 同一设备上的不同浏览器、域名或端口不共享数据。没有云端同步，也不上传烧制记录。离线缓存仅保存应用文件。
- 清除站点数据、结束隐私浏览或浏览器回收存储空间可能导致记录丢失。请定期导出 CSV 留存。当前版本没有导入功能。

标题使用 [Ma Shan Zheng](https://github.com/googlefonts/mashanzheng) 的本地字形子集，遵循 [SIL OFL 1.1](public/Ma-Shan-Zheng-OFL.txt)。

## English

Kiln Log is a mobile-first, Chinese-language firing journal for wood-fired kilns. Built with Vue 3, TypeScript and Vite, it runs as a static web app without accounts, a backend or analytics.

### At the kiln

- Name and date a firing. Open, resume or delete past firings from the home page. Deletion requires confirmation.
- Tap the temperature display for the keypad, use a preset or step by 10 or 50 °C. Steps use the last reading when the field is empty, starting at zero for a new firing. Save whole degrees from 0 to 2000 °C.
- Log a wood addition, damper movement or fan setting (off or levels 1–5) with one tap, even without a temperature. Wait for the saved message before leaving.
- The Canvas chart aligns two firings by time since creation. Actions between readings sit on the line. Actions outside that interval sit on the time axis. Neither creates an extra temperature reading.
- Export every event as CSV with local dates, times and epoch milliseconds. The PNG includes the full chart, optional comparison and latest 18 events. Save it or use native file sharing where supported.

### Run locally

Use Node.js 22.12+ and npm. From the project root, run the following commands and open the local URL printed by Vite.

```sh
npm ci
npm run dev
```

Development mode skips service worker registration. For a local production preview with offline support, use the following commands.

```sh
npm run build
npm run preview
```

Static output goes to `dist/`. Use localhost or HTTPS. Open the app online once and let the service worker cache the app files before going offline.

### Storage and privacy

The browser stores committed firings in IndexedDB, in the `firings` store of the `kiln-log` database. The chosen firing date is metadata. Each event uses the device clock at the time of entry. Saved entries persist across reloads.

Data stays in the current browser and origin, including the port. There is no upload or cloud sync. Clearing site data, closing a private session or browser storage eviction can erase records. Export CSV files regularly for safekeeping. This version has no import feature.

The locally bundled title font is a subset of [Ma Shan Zheng](https://github.com/googlefonts/mashanzheng), licensed under [SIL OFL 1.1](public/Ma-Shan-Zheng-OFL.txt).
