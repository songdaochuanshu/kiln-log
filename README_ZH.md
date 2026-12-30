# kiln-log · 柴烧窑温录

[English](README.md)

[English](#english)

一款在柴窑边单手操作的中文记录工具。用 Vue 3、TypeScript 和 Vite 开发，记录保存在本机，无需账号或追踪服务。在线预测由 Cloudflare Pages Function 调用 Agnes。

## 窑边怎么用

1. 填入烧制名称和日期，点「开始记录」。首页按最近记录时间排列历次烧制，可查看、继续记录或确认删除。
2. 点窑温读数打开大数字键盘，也可以选常用温度或点「沿用上次」填入读数。粗档为 ±10、±50，细档为 ±1、±2、±5。步进从输入值开始累加，输入为空时沿用上次温度，首次从 0 开始。点「记录温度」保存 0–2000 °C 的整数读数。
3. 点火时点一下「点火」，按钮会显示已点火和记录时刻，并禁止重复记录。添柴、闸板开关均可单击记录。点火排湿时可点「窑门留缝」，关门时点「关窑门」。两种动作都标到温度曲线上。风机按调速器输出电压记录，范围为 0–220V。精简版可点预设或输入整数。模拟版先开电源。点数字选 20V 整刻度，点小刻度选 5V 整刻度。有读数时抓住旋钮可从当前值按 1V 微调，松手记录一笔。拨到关记 0V，单独开机不记。看到「已保存」或「已记录」后再离开页面。
4. 点时间线中的记录可改温度、电压、本地日期和时分秒，点火也可以改时间，也可在添柴、闸板开、闸板关之间切换。删除单条需确认。跨日修改仍归入原烧制。
5. 漏记时，在时间线点「补记一笔」。默认是 15 分钟前添柴，也可选点火、闸板开关、窑门留缝或关闭、温度或风机电压。选 5／15／30／60 分钟前，或手动填本地日期和时分秒，保存后按时间插回该次烧制。
6. 有测温后，每保存一笔点火、温度、添柴、风机电压、闸板或窑门记录，都会自动请求 Agnes 预测。补记、修改和删除也会刷新预测。打开最后一笔超过 60 分钟的烧制时，跳过请求。等待、离线或接口失败时使用本机模型。测温和历史参考不足时，页面会说明无法估算趋势。
7. 有点火记录时，温度曲线以点火时刻为零点。无点火时，取新建时间和首笔记录中较早者。横轴上行显示当地钟点，跨零点标「次日」，下行显示经过时间。叠加对比时按各窑经过时间对齐，另列对比窑的起止钟点。点火和测温区间外的动作标在时间轴上，其余动作标在连线上。动作标记不代表测温值。
8. CSV 包含本次所有事件、当地日期时间和毫秒时间戳。PNG 长图包含完整曲线、所选对比曲线及最近 18 笔记录。支持文件分享的设备可直接分享，否则可保存图片。

### 半方马蹄窑到温提醒

| 窑温 | 提醒 |
| --- | --- |
| 500℃ | 留缝排湿后关窑门 |
| 650℃ | 架风机，开到 120V |
| 670℃ | 第一次合闸板 |
| 876℃ | 第二次合闸板 |
| 1000℃ | 第三次合闸板，风机推到 200V |
| 1220℃ | 釉开始成熟，勤看火照 |
| 1240℃ | 驻火、打开闸板，停火以火照为准 |

实时测温从节点下方达到或跨过节点时会弹横幅。支持震动的设备震动一次，点「知道了」即可关闭。每窑每个节点只提醒一次，状态随 JSON 备份保存。补记和编辑温度不会弹横幅。记录区会预告下一个适用节点，本机模型估出的升温速度大于零时才显示预计时间。

同一窑里已记过关窑门或合闸板，就跳过相应动作。风机以曾记录的实际电压为准，达到或超过目标电压就跳过，旧档位不计。1000℃ 的合闸和电压分别判断。1240℃ 时如闸板最后已记为开，仍提醒驻火和看火照。

### 添柴提醒与操作记录

实时记温时，和 45 秒到 3 分钟前窗口内最近的一笔测温比。温度持平或下降时，横幅显示「温度没升，该添柴了」及两笔温度，支持震动的设备震动一次，点「知道了」关闭。窗口内没有读数、补记或编辑时都不触发。添柴后按新记的窑温决定静默时间。低于 1000℃ 时静默 10 分钟，达到 1000℃ 时进入后火段，静默 5 分钟。关窑门后静默 10 分钟，调风机或动闸板后静默 5 分钟。烧制达到 1220℃ 后停发添柴提醒，停火以火照为准。同一窑两次提醒至少间隔 5 分钟，之后记录添柴会重置计时。提醒时间保存在本机和 JSON 备份里，刷新不会重弹同一笔。添柴后还没记新温度时，本机预测按添柴前的最后读数选用偏移。该读数达到 1000℃ 时，模型估计掉温更深、来得更早、也恢复得更快。

记温区顶部常驻显示「上次添柴 21:02 · 6 分钟前」，每 30 秒更新时间。还没记过时显示「还没记添柴」。时间线默认「全部」，连续测温折叠成一行，点开可逐笔编辑。操作始终逐条显示，也可切到「只看操作」。浏览器会记住筛选和折叠设置。

实时记温时，若最近 5 分钟内先掉温再回升，且没有添柴、关窑门、调风机或动闸板记录可解释，会问「刚才是不是添柴了？」。按掉温前的窑温分段，低于 1000℃ 至少掉 8℃，后火至少掉 12℃。点「是，补记添柴」会在开始掉温前的最后一笔读数时刻插入记录。点「不是」关闭，同一次掉温刷新后也不会重问。

上次添柴下方显示最近一个完整周期的净升温、耗时和最低读数。一个周期从一次添柴到下一次，净升温取两端各自最近 3 分钟内的最后一笔测温之差。本轮预测在本机参考同属前火或后火、起始温度与当前相差不到 100℃ 的最近最多三轮的净升温和耗时，有当前回升走势时也纳入。面板提示净升温范围、估计峰值和距常见添柴间隔的时间，后火的升温范围会收窄。添柴少于两次时显示「再记一轮添柴就能算」。

预测框主位显示预计下次添柴时的窑温区间、钟点和倒计时，下方是上次添柴的钟点、距今分钟数和上一轮净升温。周期数据不足时，主位回到 15 分钟预测。若到预计时刻时实时测温触发了添柴提醒，横幅会附上预计时间。添柴或关窑门后，本机模型估算先降后回温，回升沿用操作前约 30 分钟的测温趋势或同温段历史，区间下限参考掉温低点。

预测结果的来源和 10、15、30 分钟区间随烧制存入本机和 JSON 备份。每个到期区间用到期前后 3 分钟内最近的实测校验，没有实测就跳过。校验显示命中与否、实测减去区间中值的偏差、本场命中率和平均带符号偏差。

## 本地运行

建议使用 Node.js 22.12+ 和 npm。在项目根目录执行以下命令。

```sh
npm ci
npm run dev
```

打开终端显示的本地地址。运行 `node --test scripts/check-forecast.mjs` 可验证预测模型和模拟 Agnes 接口，运行 `node --test scripts/check-reminders.mjs` 可验证到温提醒、添柴提醒和时间线逻辑。开发模式下不注册 Service Worker。要在本机体验生产版本的离线功能，可运行以下命令。

```sh
npm run build
npm run preview
```

运行 `node --test scripts/*.mjs` 可执行全部测试。同步测试使用本地 SQLite 和模拟 IndexedDB。

构建输出位于 `dist/`。使用 localhost 或 HTTPS，在有网络时首次打开，等页眉显示「离线可用」后再断网。仅有安装图标并不保证缓存已完成。

## 部署到 Cloudflare Pages

构建命令为 `npm run build`，输出目录为 `dist/`。Pages Function 提供同源的 `/api/forecast`。在项目的「设置 → 变量和机密」中，为需要在线预测的环境添加 `AGNES_API_KEY` **机密变量**。可选服务端变量为 `AGNES_BASE_URL`（默认 `https://apihub.agnes-ai.com/v1`）和 `AGNES_MODEL`（默认 `agnes-3.0-flash`）。

需要同步的环境（Production、Preview 按需分别配置）须绑定 D1 数据库，绑定名为 `DB`，并添加 `SYNC_TOKEN` **机密变量**。浏览器中填写的同步口令应与该变量一致。`/api/sync` 会在首次收到通过鉴权和校验的请求时自动建表。

## 多设备同步

- 在已有记录的手机或电脑上，打开首页，滑到「设置」，填写「同步口令」并点「保存口令」。点「上传本地数据到云端」，等页面显示「已上传 N 场烧制，之后自动同步」。
- 在没有记录的新设备上，打开同一个站点并保存相同口令，页面会自动拉取云端记录。首次成功后，打开页面或保存记录都会自动同步，也可点「立即同步」。
- 每笔记录先写入本机。断网或接口失败时仍可照常记，联网后或下次保存记录时会重试同步。把口令留空，或清空后点保存，即可使用纯本地模式。
- 开启同步后，整场记录（含提醒状态）存到 Cloudflare D1。同一场在两台设备上都有改动时，按更新时间取整场较新的版本。同步删除的烧制不会被旧设备的数据恢复。需要归档时，请继续导出 JSON 备份。

## 数据与隐私

- 记录写入当前浏览器、当前站点来源下的 IndexedDB 数据库 `kiln-log`，对象仓库为 `firings`。事件时间默认取设备时钟。面板选择存入 localStorage。
- 旧风机记录显示为「风机旧档位 0（关）」或「风机旧档位 1」至「风机旧档位 5」。CSV 在事件栏保留旧档位，电压栏留空。有实际读数时，可在编辑中点「改为电压」。
- 同一设备上的不同浏览器、域名或端口不共享数据。未设置同步口令时，烧制记录只保存在当前浏览器。在线预测会把当前烧制最近最多 60 笔事件和可用的本机模型数值摘要经 Pages Function 发给 Agnes。预测请求不包含烧制名称或 ID。离线缓存仅保存应用文件。
- 清除站点数据、结束隐私浏览或浏览器回收存储空间可能导致记录丢失。请在首页「烧制历史」中定期点「备份全部」，将 JSON 文件另存到安全位置。
- 「恢复备份」只接受窑温录 JSON 文件。校验并确认后，按烧制 ID 补回缺少的整窑。已有相同 ID 时会跳过，即使本机少了其中几笔也不会合并。CSV 和 PNG 仅供查阅。

标题使用 [Ma Shan Zheng](https://github.com/googlefonts/mashanzheng) 的本地字形子集，遵循 [SIL OFL 1.1](public/Ma-Shan-Zheng-OFL.txt)。

## English

Kiln Log is a mobile-first, Chinese-language firing journal for wood-fired kilns. Built with Vue 3, TypeScript and Vite, it stores firings locally and uses a Cloudflare Pages Function for Agnes forecasts. The app requires no account and has no analytics.

### At the kiln

- Name and date a firing. Open, resume or delete past firings from the home page. Deletion requires confirmation.
- Tap the temperature display for the keypad, use a preset or step by 1, 2, 5, 10 or 50 °C. Steps use the last reading when the field is empty, starting at zero for a new firing. Save whole degrees from 0 to 2000 °C.
- Tap 「点火」 to log ignition. The button shows the time once saved and disables repeat logging. Use the timeline to backfill, correct or delete ignition.
- Tap to log wood, damper or kiln door actions. Record the door ajar for ignition and drying, then record when you close it. Record fan output from 0 to 220 V using a preset, a custom integer, or the simulated dial. Release the dial to save once. Switching off records 0 V. After switching on, select the voltage.
- Tap any timeline row to correct a reading, action or local date and time, or confirm deletion. Events stay with their firing across dates.
- Choose 「补记一笔」 to enter a missed event. Wood added 15 minutes ago is selected by default. The other shortcuts are 5, 30 and 60 minutes ago. You can enter a local date and time down to the second.
- After the first temperature reading, saving, backfilling, editing or deleting an event requests a forecast from Agnes. Opening a firing whose latest event is over 60 minutes old skips the request. When offline or waiting for Agnes, or if the request fails, the on-device model estimates the trend when enough data is available.
- Live readings that cross a threshold show a dismissible, one-time banner and vibrate when supported. The recorder previews the next applicable action and shows an ETA when the on-device heating rate is positive. Backfilling and editing do not trigger banners. See the table above for this kiln’s thresholds.
- If a live reading is flat or lower than the most recent reading from 45 seconds to 3 minutes earlier, the banner suggests adding wood and shows the comparison. After adding wood, the reminder pauses for 10 minutes below 1000°C and 5 minutes at or above 1000°C, based on the new reading. Closing the door pauses reminders for 10 minutes. Fan or damper changes pause them for 5 minutes. The on-device model estimates a deeper, shorter dip if the last reading before adding wood was at least 1000°C. It stops after the firing reaches 1220°C. The 5-minute cooldown is saved per firing and resets when a subsequent wood addition is logged.
- The recorder shows the last wood addition's local time and elapsed minutes at the top, updated every 30 seconds. The timeline defaults to All and remembers whether you switch to Actions only.
- An unexplained drop followed by a rebound within five minutes can ask whether you added wood. Confirm to backfill the addition at the last reading before the drop, or dismiss the question for that dip.
- The recorder shows the latest complete wood cycle's net gain, duration and low. The on-device estimate uses up to three cycles starting within 100°C of current temperatures and in the same firing phase and the current recovery trend when available. The predicted gain range narrows in late fire.
- Consecutive readings fold into expandable summaries by default, while actions stay visible. The forecast panel shows the last wood addition and the estimated clock time and countdown for the next one.
- Forecast verification keeps the published ranges with each firing and in JSON backups, and checks each against the closest reading within three minutes of its target. The chart shows local clock time above elapsed time, with comparison firings aligned by elapsed time.
- The chart uses ignition as elapsed time zero for each firing, including comparisons. Without an ignition entry, the earlier of creation and the first entry sets zero. The ignition marker and actions outside the measured interval sit on the time axis. Other actions sit on the line between readings.
- Export every event as CSV with local dates, times and epoch milliseconds. The PNG includes the full chart, optional comparison and latest 18 events. Save it or use native file sharing where supported.

### Sync between devices

On a device with existing firings, open the home page Settings (「设置」), enter and save the passphrase in 「同步口令」, then tap 「上传本地数据到云端」. An empty device downloads the cloud records automatically when you save the same passphrase. After the first successful sync, opening the page and saving records sync automatically. Tap 「立即同步」 to sync on demand.

Each entry saves locally first. Keep recording if the device is offline or the endpoint fails. Sync retries on reconnect or the next save. Clear and save the passphrase for local-only mode. Sync stores the full firings, including reminder state, in D1. The newer whole firing wins a conflict, and synced deletions stay deleted.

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

### Deploy to Cloudflare Pages

Build with `npm run build` and publish `dist/`. In the Pages project's **Settings → Variables and Secrets**, set `AGNES_API_KEY` as a secret for environments that need AI forecasts. Optional variables are `AGNES_BASE_URL` (default `https://apihub.agnes-ai.com/v1`) and `AGNES_MODEL` (default `agnes-3.0-flash`).

To enable sync, bind a D1 database named `DB` in Pages and set the `SYNC_TOKEN` secret in each environment that uses sync. Enter the same passphrase in the browser. The first authorized, valid request to `/api/sync` creates the table automatically.

### Storage and privacy

The browser stores committed firings in IndexedDB, in the `firings` store of the `kiln-log` database. Events default to the device clock. The panel preference uses localStorage. Legacy fan levels 0–5 appear in the CSV event field with voltage left blank. Level 0 means off.

With no sync passphrase, firing data stays in the current browser and origin, including the port. Forecasting sends up to 60 events from the current firing and a numeric summary of the on-device forecast, when available, to Agnes through Cloudflare Pages. Forecast requests omit firing names and IDs. Clearing site data, closing a private session or browser storage eviction can erase records. Use the history section to save a JSON backup of all firings. Restoring a backup adds only missing firings. It skips matching firing IDs entirely, even when individual entries differ. CSV and PNG files are for review only.

The locally bundled title font is a subset of [Ma Shan Zheng](https://github.com/googlefonts/mashanzheng), licensed under [SIL OFL 1.1](public/Ma-Shan-Zheng-OFL.txt).

## 许可证

[MIT](LICENSE)
