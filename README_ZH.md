# kiln-log · 柴烧窑温录

[English](README.md)

[English](#english)

一款在柴窑边单手操作的中文记录工具。用 Vue 3、TypeScript 和 Vite 开发，静态文件即可运行。无需账号、后端或追踪服务。

## 窑边怎么用

1. 填入烧制名称和日期，点「开始记录」。首页按最近记录时间排列历次烧制，可查看、继续记录或确认删除。
2. 点窑温读数打开大数字键盘，也可以选常用温度或点「沿用上次」填入读数。±10、±50 从输入值开始调整，输入为空时沿用上次温度，首次从 0 开始。点「记录温度」保存 0–2000 °C 的整数读数。
3. 添柴、闸板开关均可单击记录。风机按调速器输出电压记录，范围为 0–220V。精简版可点预设或输入整数。模拟版先开电源。点数字选 20V 整刻度，点小刻度选 5V 整刻度。有读数时抓住旋钮可从当前值按 1V 微调，松手记录一笔。拨到关记 0V，单独开机不记。看到「已保存」或「已记录」后再离开页面。
4. 点时间线中的记录可改温度、电压、本地日期和时分秒，也可在添柴、闸板开、闸板关之间切换。删除单条需确认。跨日修改仍归入原烧制。
5. 温度曲线从新建时或更早的首笔记录起计时，可选另一窑叠加对比。两次测温之间的动作标在连线上，区间外标在时间轴上。动作标记不代表测温值。
6. CSV 包含本次所有事件、当地日期时间和毫秒时间戳。PNG 长图包含完整曲线、所选对比曲线及最近 18 笔记录。支持文件分享的设备可直接分享，否则可保存图片。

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

构建输出位于 `dist/`。使用 localhost 或 HTTPS，在有网络时首次打开，等页眉显示「离线可用」后再断网。仅有安装图标并不保证缓存已完成。

## 数据与隐私

- 记录写入当前浏览器、当前站点来源下的 IndexedDB 数据库 `kiln-log`，对象仓库为 `firings`。事件时间默认取设备时钟。面板选择存入 localStorage。
- 旧风机记录显示为「风机旧档位 0（关）」或「风机旧档位 1」至「风机旧档位 5」。CSV 在事件栏保留旧档位，电压栏留空。有实际读数时，可在编辑中点「改为电压」。
- 同一设备上的不同浏览器、域名或端口不共享数据。没有云端同步，也不上传烧制记录。离线缓存仅保存应用文件。
- 清除站点数据、结束隐私浏览或浏览器回收存储空间可能导致记录丢失。请在首页「烧制历史」中定期点「备份全部」，将 JSON 文件另存到安全位置。
- 「恢复备份」只接受窑温录 JSON 文件。校验并确认后，按烧制 ID 补回缺少的整窑。已有相同 ID 时会跳过，即使本机少了其中几笔也不会合并。CSV 和 PNG 仅供查阅。

标题使用 [Ma Shan Zheng](https://github.com/googlefonts/mashanzheng) 的本地字形子集，遵循 [SIL OFL 1.1](public/Ma-Shan-Zheng-OFL.txt)。

## English

Kiln Log is a mobile-first, Chinese-language firing journal for wood-fired kilns. Built with Vue 3, TypeScript and Vite, it runs as a static web app without accounts, a backend or analytics.

### At the kiln

- Name and date a firing. Open, resume or delete past firings from the home page. Deletion requires confirmation.
- Tap the temperature display for the keypad, use a preset or step by 10 or 50 °C. Steps use the last reading when the field is empty, starting at zero for a new firing. Save whole degrees from 0 to 2000 °C.
- Tap to log wood or damper actions. Record fan output from 0 to 220 V using a preset, a custom integer, or the simulated dial. Release the dial to save once. Switching off records 0 V. After switching on, select the voltage.
- Tap any timeline row to correct a reading, action or local date and time, or confirm deletion. Events stay with their firing across dates.
- The Canvas chart starts each firing at creation or its earliest event, whichever came first. Actions between readings sit on the line. Actions outside that interval sit on the time axis. Neither creates an extra temperature reading.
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

The browser stores committed firings in IndexedDB, in the `firings` store of the `kiln-log` database. Events default to the device clock. The panel preference uses localStorage. Legacy fan levels 0–5 appear in the CSV event field with voltage left blank. Level 0 means off.

Data stays in the current browser and origin, including the port. There is no upload or cloud sync. Clearing site data, closing a private session or browser storage eviction can erase records. Use the history section to save a JSON backup of all firings. Restoring a backup adds only missing firings. It skips matching firing IDs entirely, even when individual entries differ. CSV and PNG files are for review only.

The locally bundled title font is a subset of [Ma Shan Zheng](https://github.com/googlefonts/mashanzheng), licensed under [SIL OFL 1.1](public/Ma-Shan-Zheng-OFL.txt).

## 许可证

[MIT](LICENSE)
