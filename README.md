# Earth Explorer

A realistic 3D Earth in the browser. Spin it, zoom from the whole planet down to city scale, and click
any country, state or province to learn about it.

**Live site: [earth-explorer.shahpriyank2004.workers.dev](https://earth-explorer.shahpriyank2004.workers.dev)**

![The globe showing North and South America with country borders](docs/screenshot.jpg)

## Features
- Satellite imagery and world terrain, streamed from Cesium ion
- Spin by dragging; zoom with a scroll wheel, trackpad pinch or touch, from 40,000 km down to 1.5 km
- Country borders everywhere, with disputed borders and lines of control drawn dashed
- State and province borders that appear once you zoom in
- About 7,300 city and town names, more appearing as you zoom in
- Click a name, or anywhere on land, to open that place's sidebar: photo, flag, key facts, history,
  geography, culture, and its most visited or famous places
- Search any place by name (countries, cities, landmarks, parks, natural wonders) and fly there
- Sign in with Google to save places: they show as pins on the globe and follow you between devices
- Always fully lit, always looking straight down: a clean, map-like view of a real globe
- Loading screen, and a clear message if the imagery can't be reached

See [CHANGELOG.md](CHANGELOG.md) for what changed in each release, and
[ARCHITECTURE.md](ARCHITECTURE.md) for how it works and why it's built this way.

## Built with
- [CesiumJS](https://cesium.com/platform/cesiumjs/) for the 3D globe, inside a thin React wrapper
- [Cesium ion](https://cesium.com/platform/cesium-ion/) for imagery and terrain (free tier)
- [Natural Earth](https://www.naturalearthdata.com/) border data, processed with [mapshaper](https://github.com/mbloch/mapshaper)
- [Wikidata](https://www.wikidata.org) and [Wikipedia](https://en.wikipedia.org) for facts, text and photos
- [Cloudflare Workers](https://workers.cloudflare.com) for hosting, the API and its cache, and D1 for saved places
- [Firebase Authentication](https://firebase.google.com/products/auth) for Google sign-in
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
You need Node.js 22.18 or newer and a free [Cesium ion](https://ion.cesium.com) access token.

```bash
npm install
cp .env.example .env.local   # then paste your token after VITE_CESIUM_ION_TOKEN=
npm run dev                  # opens at http://localhost:5173
```

Other commands:
- `npm run build`: production build into `dist/` (the token must be set at build time)
- `npm test`: run the tests
- `npm run lint`: lint the code
- `npx wrangler dev`: run the built site with its Worker (run `npm run build` first)
- `npm run build:borders`, `build:places`, `build:areas`, `build:rivers`, `build:trails`,
  `build:attractions`: regenerate the files in `public/data/`

Google sign-in is optional: its button stays hidden until the two `VITE_FIREBASE_*` values in
`.env.example` are set. To use your own Firebase project, also change `FIREBASE_PROJECT_ID` in
`wrangler.jsonc`.

## Credits
Imagery and terrain © Cesium ion and its data providers (shown in the app's attribution).
Border data from [Natural Earth](https://www.naturalearthdata.com/), public domain.
Camino de Santiago routes © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright);
`public/data/trail-lines.json` is available under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).
Place text from Wikipedia ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)), facts from
Wikidata (CC0), and photos from Wikimedia Commons (credited in the sidebar).
