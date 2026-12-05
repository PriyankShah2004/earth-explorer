# Changelog

Notable changes to this project, written for people using the site rather than for developers.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/) (pre-1.0: a minor bump for each finished plan phase).

## [Unreleased]

### Added
- Country borders on the globe. Disputed borders and lines of control are shown dashed.
- State and province borders appear once you zoom in.

### Fixed
- Borders no longer have missing sections. Some US state lines and stretches of country borders
  (such as the Rio Grande part of the US–Mexico border) were cut off.
- Borders line up more precisely with the satellite imagery when zoomed in close.
- Pinch-to-zoom on a trackpad now zooms the globe at a natural speed (before, only a mouse scroll
  wheel worked).
- The view now always stays looking straight down at the Earth, whatever gesture is used.

## [0.1.0] - 2026-12-03

First working globe.

### Added
- A realistic 3D Earth with satellite imagery and world terrain from Cesium ion.
- Spin the globe by dragging; zoom with the scroll wheel, from the whole Earth (40,000 km) down to
  city scale (1.5 km).
- The Earth is always fully lit: no night side.
- A clear setup message when the Cesium ion token is missing.

### Notes
- Camera tilt and free-look are switched off on purpose.
- The globe takes about a second to appear while terrain loads; a loading screen is planned.
