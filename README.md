<p align="center"><img src="public/icon-512.png" width="120" alt="logo" /></p>

# Kiln Log · 柴烧窑温录

[中文](README_ZH.md)

A one-handed firing recorder for wood-kiln potters, designed to be used beside a hot kiln. No account, no backend, no tracking; data stays in your browser (IndexedDB). The interface is in Chinese.

Live: https://kiln-log.pages.dev

## Features

- **Big-button recording**: temperature readings with a large numeric keypad and presets, stoking and damper actions in one tap
- **Fan voltage**: recorded as the speed controller's output voltage (0–220V), with a simple preset panel and a simulated mode that recreates the physical thyristor controller — LED display, rotary knob with 0–220 scale, power switch; drag the knob, release to record
- **Editable timeline**: tap any entry to change its value, type, date and time, or delete it
- **Firing curves**: automatic temperature curve per firing, overlay another firing for comparison
- **Export**: long-image and CSV export of a firing, plus JSON backup of all firings. Restore adds missing firings and skips existing IDs

## Tech

Vue 3 + TypeScript + Vite, IndexedDB storage, deployed on Cloudflare Pages; push to `main` auto-deploys.

## Development

```bash
npm ci
npm run dev
npm run build   # output in dist/
```

## License

[MIT](LICENSE)
