// Builds the border files the globe loads, from Natural Earth (public domain, naturalearthdata.com).
// Run with `npm run build:borders`. Raw downloads are cached in data/raw/ (gitignored);
// the small processed outputs in public/data/ are committed, so normal builds need no network.
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import mapshaper from 'mapshaper'

const SOURCE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson'
const RAW_DIR = 'data/raw'
const OUT_DIR = 'public/data'

const jobs = [
  {
    // Land borders between countries. Coastlines come from the satellite imagery itself.
    source: 'ne_10m_admin_0_boundary_lines_land',
    output: 'countries.json',
    commands: [
      // "Lease limit" and "Overlay limit" are administrative notes, not borders.
      `-filter "FEATURECLA !== 'Lease limit' && FEATURECLA !== 'Overlay limit'"`,
      // Disputed lines, lines of control and indefinite frontiers are drawn differently.
      `-each "disputed = !FEATURECLA.startsWith('International')"`,
      '-filter-fields disputed',
      '-simplify 40% keep-shapes',
    ],
  },
  {
    // Borders between states, provinces and other first-level divisions.
    source: 'ne_10m_admin_1_states_provinces_lines',
    output: 'states.json',
    commands: [
      // Keep every real border. Many US state lines are classed as "statistical" boundaries
      // (they double as census region lines), so only drop the short "indicator" markers.
      `-filter "FEATURECLA !== 'Admin-1 boundary indicator'"`,
      '-filter-fields',
      '-simplify 15% keep-shapes',
    ],
  },
]

mkdirSync(RAW_DIR, { recursive: true })
mkdirSync(OUT_DIR, { recursive: true })

for (const job of jobs) {
  const rawPath = `${RAW_DIR}/${job.source}.geojson`
  if (!existsSync(rawPath)) {
    console.log(`Downloading ${job.source}…`)
    const response = await fetch(`${SOURCE}/${job.source}.geojson`)
    if (!response.ok) throw new Error(`Download failed (${response.status}): ${job.source}`)
    await writeFile(rawPath, Buffer.from(await response.arrayBuffer()))
  }

  const outPath = `${OUT_DIR}/${job.output}`
  await mapshaper.runCommands(
    [`-i ${rawPath}`, ...job.commands, `-o ${outPath} format=topojson quantization=1000000`].join(' '),
  )
  console.log(`${outPath}: ${(statSync(outPath).size / 1024).toFixed(0)} KB`)
}
