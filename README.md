# Globe

A realistic 3D Earth in the browser. Spin it, zoom from the whole planet down to city scale, and see
accurate country, state and province borders over real satellite imagery.

![The globe showing North and South America with country borders](docs/screenshot.jpg)

## Features
- Satellite imagery and world terrain, streamed from Cesium ion
- Spin by dragging; zoom with a scroll wheel, trackpad pinch or touch, from 40,000 km down to 1.5 km
- Country borders everywhere, with disputed borders and lines of control drawn dashed
- State and province borders that appear once you zoom in
- Country, state and province names; click one to open a sidebar with its details
- Always fully lit, always looking straight down: a clean, map-like view of a real globe
- Loading screen, and a clear message if the imagery can't be reached

See [CHANGELOG.md](CHANGELOG.md) for what changed in each release.

## Built with
- [CesiumJS](https://cesium.com/platform/cesiumjs/) for the 3D globe, inside a thin React wrapper
- [Cesium ion](https://cesium.com/platform/cesium-ion/) for imagery and terrain (free tier)
- [Natural Earth](https://www.naturalearthdata.com/) border data, processed with [mapshaper](https://github.com/mbloch/mapshaper)
- React, TypeScript and Vite

## Notable details
- **Borders are pre-processed at build time.** `scripts/build-borders.mjs` turns Natural Earth's
  detailed boundary lines into compact TopoJSON (about 40 m precision). The 2.4 MB state file only
  downloads the first time you zoom in close enough to need it.
- **Trackpad pinch-to-zoom.** Browsers report a pinch as tiny Ctrl + scroll events, which Cesium
  ignores and the browser would treat as page zoom. The app intercepts them and turns them into
  smooth globe zoom.
- **No accidental tilting.** Tilt controls are off, and a per-frame check snaps the camera back to
  looking straight down if any gesture manages to tilt it.
- **Renders only when something changes**, which saves battery when the globe is still.

## Run it locally
You need Node.js 20 or newer and a free [Cesium ion](https://ion.cesium.com) access token.

```bash
npm install
cp .env.example .env.local   # then paste your token after VITE_CESIUM_ION_TOKEN=
npm run dev                  # opens at http://localhost:5173
```

Other commands:
- `npm run build`: production build into `dist/` (the token must be set at build time)
- `npm run lint`: lint the code
- `npm run build:borders`: regenerate the border files from Natural Earth

## Credits
Imagery and terrain © Cesium ion and its data providers (shown in the app's attribution).
Border data from [Natural Earth](https://www.naturalearthdata.com/), public domain.
