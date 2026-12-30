<p align="center"><img src="public/icon-512.png" width="120" alt="logo" /></p>

# Kiln Log · 柴烧窑温录

[中文](README_ZH.md)

A one-handed firing recorder for wood-kiln potters, designed to be used beside a hot kiln. No account or tracking. Firings are saved in your browser (IndexedDB). The interface is in Chinese.

Live: https://kiln-log.pages.dev

## Features

- **Big-button recording**: enter a temperature with the keypad or presets, or adjust by −50, −10, −5, −2, −1, +1, +2, +5, +10 or +50 °C. Adjustments start from the last reading when the input is empty (0 °C for a new firing). Tap 「记录温度」 to save.
- **Ignition**: tap 「点火」 once to save the time you light the kiln. The button shows the recorded time and disables repeat logging. Add a missed ignition in the timeline, where you can also correct its time or delete it.
- **Kiln door**: tap 「窑门留缝」 to record the door left ajar for ignition and drying, and 「关窑门」 when you shut it. The timeline and curve mark both actions.
- **Fan voltage**: recorded as the speed controller's output voltage (0–220V), with a simple preset panel and a simulated mode that recreates the physical thyristor controller — LED display, rotary knob with 0–220 scale, power switch; drag the knob, release to record
- **Editable timeline**: tap an entry to edit or delete it. To log something you missed, tap 「补记一笔」 (add a past entry), choose ignition, wood, damper open/close, kiln door ajar/closed, temperature or fan voltage, then choose 5, 15, 30 or 60 minutes ago or enter the local date, hours, minutes and seconds. The default is wood added 15 minutes ago. Entries are inserted in time order within the selected firing.
- **AI temperature forecast**: once there is a temperature reading, saving any entry, including ignition, wood, voltage, damper and kiln door changes, automatically requests a fresh Agnes forecast. Adding a past entry, editing or deleting also refreshes it. Opening a firing whose last recorded event is more than 60 minutes old skips the request. The on-device model takes over while waiting, offline, or when the API fails. It needs enough readings or comparable firing history to estimate a trend. If wood was added after the last reading, the on-device model uses a deeper, shorter dip when that reading was at least 1000°C.
- **Forecast verification**. The firing and its JSON backup keep the published 10, 15 and 30 minute ranges and source. Each range matures from its forecast anchor and is checked against the closest reading within three minutes on either side. Without a reading in that window it is left out. The check shows the range, actual reading, hit or miss, and signed difference from the midpoint. Firing totals count each checked range and show the hit rate and mean signed difference.
- **Temperature reminders** for the half-size horseshoe kiln: close the door around 500°C after drying it ajar, set the fan to 120 V at 650°C, close the damper in stages at 670°C, 876°C and 1000°C, and raise the fan to 200 V at 1000°C. Check the cones often at 1220°C as the glaze begins to mature. At 1240°C, hold the fire and open the damper. Use the cones to decide when to stop firing.
- A live reading that crosses a threshold from below shows a dismissible banner and vibrates once where supported. Each threshold alerts once per firing. The recorder previews the next applicable threshold and estimates time from the on-device model when its heating rate is positive. Backfilling and editing never trigger a banner. An earlier door or damper closure or a recorded fan voltage at or above the target clears that action. The 1240°C opening cue is skipped if the latest damper setting is open.
- **Add-wood reminder**. A live reading at or below the most recent reading from 45 seconds to 3 minutes earlier shows a temperature comparison in the reminder banner. Tap 「知道了」 to dismiss it. After adding wood, the reminder waits 10 minutes when the new reading is below 1000°C and 5 minutes from 1000°C. Closing the door pauses reminders for 10 minutes. Fan or damper changes pause them for 5 minutes. It stops once the firing reaches 1220°C. Each firing saves its 5-minute reminder cooldown locally and in JSON backups. Logging a subsequent wood addition resets the cooldown, and reloading does not show the same reminder again.
- The top of the recorder shows the latest wood addition's local time and minutes ago, updated every 30 seconds, or 「还没记添柴」 before any wood is logged. The timeline defaults to 「全部」 (All). Choose 「只看操作」 (Actions only) to hide temperature readings. The browser remembers the filter.
- **Missed wood entries**. A live reading that starts to rebound after a drop within five minutes can ask whether you added wood. The drop must reach 8°C below 1000°C or 12°C at or above it, based on the pre-drop reading. An existing wood addition, door closure, fan or damper change in that window suppresses the question. 「是，补记添柴」 saves the wood addition at the last reading before the drop. 「不是」 dismisses it. The same drop is asked about only once, including after a reload.
- **Wood cycles**. The recorder shows the latest complete interval between wood additions, its duration, net gain and lowest reading. The calculation uses the last reading within three minutes before each boundary. The on-device estimate uses up to three cycles starting within 100°C of current temperatures and in the same firing phase and the current recovery trend when available. The estimate includes a gain range, peak and time to the usual next addition. The gain range narrows in late fire.
- The forecast panel leads with the estimated temperature at the next wood addition, its local time and countdown, followed by the last addition and last cycle's gain. When the cycle estimate is unavailable, the 15-minute forecast takes the main slot. When a live stoke reminder coincides with that estimate, its banner includes the time. After wood or door closure, the on-device forecast estimates a dip and a recovery toward the pre-operation trend. During recovery the lower range is constrained by the estimated or measured trough.
- The timeline groups consecutive readings by default. Each summary opens to editable readings. Actions are always individual rows, and the browser remembers the fold setting.
- The curve shows local clock time above elapsed time and identifies the next day across midnight. Comparison firings align on elapsed time and show their own clock times separately.
- **Firing curves**: the ignition marker sets elapsed time zero for each firing, including comparisons. If a firing has no ignition entry, the curve starts at the earlier of creation and its first entry.
- **Export**: long-image and CSV export of a firing, plus JSON backup of all firings. Restore adds missing firings and skips existing IDs

The forecast endpoint sends up to 60 events from the current firing and a numeric summary from the on-device model, when available, to Agnes. These forecast requests omit firing names and IDs.

## Sync between your devices

- On the device with your existing firings, open the home page and scroll to Settings (「设置」). Enter the sync passphrase in 「同步口令」, tap 「保存口令」, and tap 「上传本地数据到云端」. Wait for the upload confirmation showing the number of firings.
- On a new device with no firings, open the same site and save the same passphrase. It downloads the cloud records automatically. Once connected, opening the page or saving changes syncs automatically. Tap 「立即同步」 to sync on demand.
- Firings always save in IndexedDB first. If the app is offline or the endpoint fails, keep recording as usual. Sync retries when the device reconnects or you save another entry. To use local-only mode, leave the passphrase blank or clear and save it.
- With sync enabled, Cloudflare D1 stores complete firings, including reminder state. If both devices edit the same firing, the more recent version of that whole firing wins. A synced deletion stays deleted even if an offline device still has a copy. Keep using JSON backups for archival copies.

## Cloudflare Pages

Build the Vue 3 + TypeScript + Vite app with `npm run build` and publish `dist/`. The Pages Function at `/api/forecast` runs on Cloudflare. In the Pages project's **Settings → Variables and Secrets**, add `AGNES_API_KEY` as a **secret** for each environment that should use Agnes. Optional server-side variables are `AGNES_BASE_URL` (defaults to `https://apihub.agnes-ai.com/v1`) and `AGNES_MODEL` (defaults to `agnes-3.0-flash`).

For sync, bind a D1 database as `DB` and set `SYNC_TOKEN` as a secret in every Pages environment that uses it, including Production and Preview as applicable. Set the browser’s sync passphrase to that secret. The `/api/sync` function creates its table on the first authorized, valid request.

## Development

```bash
npm ci
npm run dev
npm run typecheck
npm run build   # output in dist/
```

Vite serves the frontend locally. The on-device forecast is available whenever there is enough data. Run `node --test scripts/check-forecast.mjs` for the forecast and simulated Agnes endpoint, and `node --test scripts/check-reminders.mjs` for threshold reminders, add-wood reminders and timeline behavior.

## License

[MIT](LICENSE)
