import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    // Where Cesium fetches its static assets (copied there by scripts/copy-cesium.mjs).
    CESIUM_BASE_URL: JSON.stringify('/cesium/'),
  },
})
