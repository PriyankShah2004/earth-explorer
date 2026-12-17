import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    // Where Cesium fetches its static assets (copied there by scripts/copy-cesium.mjs).
    CESIUM_BASE_URL: JSON.stringify('/cesium/'),
    // Shown in the corner of the app; bumped in package.json at each release.
    __APP_VERSION__: JSON.stringify(version),
  },
})
