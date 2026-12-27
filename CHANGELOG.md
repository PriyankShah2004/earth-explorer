# Changelog

Notable changes to this project, written for people using the site rather than for developers.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/) (pre-1.0: a minor bump for new features, a patch bump for fixes only).

## [Unreleased]

## [0.5.0] - 2026-12-27

Rivers and the Camino de Santiago light up, and a new glass look.

### Added
- About 900 rivers light up along their course when you open them, like the Yamuna, Ganges or Nile, and
  the view fits the river.
- The Camino de Santiago: search for "Camino" to light up its routes from Portugal to Poland, or open one route,
  such as the French Way, the Portuguese Way or the Camino del Norte. Paths are from OpenStreetMap.
- On computers too, you can now minimize a place's details: click the arrow at the top of the panel to
  shrink it to a small bar while the place stays highlighted, and click the bar to bring it back.
- A "Cities" button hides or shows city names, and remembers your choice.

### Changed
- A place's details have a new look: a floating pane of frosted glass that picks up the colors of the globe
  behind it and of the place's own photo. The search box, buttons and menus match.
- The "State borders" button is now "States": it hides state and province names along with their borders, for
  a clean view of just countries. While they're hidden, clicking the map opens the country.

### Fixed
- State and province names no longer disappear because a big city sits in the same spot. The name now moves
  over within the state, so Uttar Pradesh, for example, shows as soon as you zoom in to states.

## [0.4.0] - 2026-12-25

More room for the globe on phones, and rivers in search.

### Added
- On phones, you can minimize a place's details to a small bar and explore the globe while the place
  stays highlighted. Swipe the top of the panel down, or tap the arrow; swipe up or tap the bar to
  bring the details back.

### Fixed
- Rivers, like the Ganges, Yamuna, Nile and Amazon, now show up in search.
- Search no longer says "No places found" when the search service has a brief problem.

## [0.3.0] - 2026-12-24

Place names, details, search, sign-in and saved places. First version on the web.

### Added
- Country, state and province names on the globe. More names appear as you zoom in, and labels
  never overlap. Long names are shortened with "…". Country names stay hidden on the fully
  zoomed-out globe and appear once you zoom in partway.
- Click a name to open a sidebar with the full name and key facts: continent, region and population
  for countries, and the country for states and provinces. Includes a link to read more on Wikipedia.
- Click anywhere on land to open that place: the country when zoomed out, or the state or province
  once state borders are showing. The view glides over to center on it.
- A richer sidebar for every country, state and province: a photo banner, the flag, and tabs for
  Overview, Stats, History, Geography, Culture and "Known for" (the most visited places, with
  yearly visitor numbers, and food), with text from Wikipedia and facts from Wikidata. Tabs with
  nothing to show are left out, so smaller places have fewer.
- Countries without visitor numbers show their most famous places under "Known for" instead.
- Place details load in one quick step and open almost instantly once anyone has viewed that
  place in the past week.
- Sign in with Google from the top-left corner. You can sign out or delete your account from the
  menu under your picture.
- Save places with the ♡ button: any country, state or province, and the places listed under
  "Known for". Saved places appear as pins on the globe and in "Saved places" in your account
  menu, where you can jump back to one or remove it. They follow you to any device you sign in on,
  and deleting your account deletes them too.
- Search for any place by name in the top-left corner: a country like "Italy", a landmark like
  "Leaning Tower of Pisa", or a natural wonder like "Grand Canyon". Suggestions appear as you
  type, each with a short description, so similarly named places are easy to tell apart. Pick one
  and the globe flies there and marks the spot with a yellow pin.
- City and town names, each with a dot on the spot, appear as you zoom in: the biggest cities
  first, smaller towns further down. National capitals have a ringed dot. City names can't be
  clicked yet; clicking one opens the state or country it's in.
- The country, state or province you have open is highlighted on the globe, with a glowing yellow
  edge and a light tint. Up close only the edge stays, so the imagery is clear.
- A "State borders" button under the sign-in button hides or shows state and province borders,
  for a cleaner view. Country borders always stay. Your choice is remembered next time you visit.
- Mountain ranges, deserts, islands and other natural regions (like the Alps or the Sahara), and
  US national parks (like Yosemite), are highlighted when you open them from search, and the view
  zooms to fit all of them.
- Every place you find with search now opens its own sidebar, with a photo, text and facts, instead
  of the state or country it's in. You can save it with ♡ too, and reopen it from your saved places.
- A loading screen while the Earth loads, instead of a blank black page.
- A clear message with a "Try again" button if the Earth can't be loaded.
- The app version in the bottom-right corner. Click it to see what changed in each release.

### Fixed
- Opened places are centered properly beside the sidebar on computers, instead of slightly under it.
- Long country and state names, like Bosnia and Herzegovina, are shown on two lines so they fit
  between their neighbours. Bosnia and Herzegovina's name now appears at about the same zoom as
  Croatia's and Serbia's, instead of only when zoomed far in.
- State and province borders and names appear a little earlier as you zoom in, and before the
  first city names instead of after them.
- Names on the globe no longer hide underneath the pins of saved or searched places.
- A place opened from search or your saved places is centered in the part of the screen you can
  see, beside the sidebar (or above it on phones), instead of behind it.
- Zooming in to state level no longer pauses for a second or so while borders and names load.
- All state and province names in view appear together, instead of the ones near the edge of the
  screen (like West Virginia) showing up later.
- Country and state names are larger and drawn as smooth, crisp text instead of pixelated
  graphics, so they stay easy to read on large monitors and Windows screens.
- State and province borders are a little thicker, so they are easier to see.
- Areas are right for about 35 states and provinces that were shown far too large or too small, and
  very small places show a decimal (Vatican City was "0 km²").
- GDP uses the right currency sign for Germany (€) and Canada (CA$), instead of US$.
- Founding dates before the year 1 say "BC", and time zone ranges with half hours read correctly.
- If state borders or names fail to load, zooming or clicking tries again instead of leaving them out.
- A place's details no longer load forever on a stuck connection; you get a "Try again" button.
- On phones, the version number no longer covers the map credits.

## [0.2.0] - 2026-12-07

Country, state and province borders.

### Added
- Country borders on the globe. Disputed borders and lines of control are shown dashed.
- State and province borders appear once you zoom in, without slowing down the zoomed-out view.

### Fixed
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
