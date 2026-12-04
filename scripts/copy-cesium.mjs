// Cesium loads its web workers, images and widget styles at runtime from CESIUM_BASE_URL.
// Copy them from node_modules into public/cesium so Vite serves them in dev and ships them in the build.
import { cpSync, rmSync } from 'node:fs'

const source = 'node_modules/cesium/Build/Cesium'
const target = 'public/cesium'

rmSync(target, { recursive: true, force: true })
for (const dir of ['Assets', 'ThirdParty', 'Widgets', 'Workers']) {
  cpSync(`${source}/${dir}`, `${target}/${dir}`, { recursive: true })
}
console.log(`Copied Cesium assets to ${target}`)
