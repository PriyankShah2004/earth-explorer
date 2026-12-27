# Architecture

How Earth Explorer is put together, and why. For running it, see [README.md](README.md).

## The short version

```mermaid
flowchart LR
  subgraph Browser
    UI[React UI<br/>sidebar, search, account menu]
    Globe[Globe<br/>CesiumJS]
  end
  subgraph Cloudflare
    Static[Static files<br/>app + border and place data]
    Worker[Worker<br/>/api/*]
    KV[(Workers KV<br/>place details, one week)]
    D1[(D1<br/>saved places)]
  end
  Ion[Cesium ion<br/>imagery + terrain]
  Wiki[Wikidata, Wikipedia,<br/>Wikimedia Commons]
  Firebase[Firebase Auth<br/>Google sign-in]

  UI <-->|props| Globe
  Globe --> Ion
  Globe --> Static
  UI -->|place details, search| Worker
  UI -->|sign in| Firebase
  Worker --> KV
  Worker --> D1
  Worker -->|not cached yet| Wiki
  UI -.->|if the Worker fails| Wiki
```

The site is mostly static files. The globe runs entirely in the browser. One small Worker does
what a browser can't: sharing cached place details between visitors, checking who is signed in,
and storing each person's saved places. It also answers searches, so the search provider can
change later (or need a secret key) without touching the browser code.

## What happens when you click a place

1. Cesium turns the click into a longitude and latitude. If it landed on a name, that's the place.
   Otherwise `src/places/regions.ts` finds which country or state outline contains the point.
2. The globe tells React through `onSelectPlace`. React opens the sidebar, and the camera centers
   on the place. The sidebar folds to a bar, and on phones it is a sheet that
   can also be swiped (`src/ui/useSheetSwipe.ts`); the place stays open meanwhile, which keeps it highlighted.
3. `src/places/details.ts` asks the Worker for `/api/place/Q30?kind=country` (`Q30` is the
   Wikidata ID of the United States).
4. The Worker answers from KV if anyone opened that place in the past week (about 0.15 s).
   Otherwise it makes 3 to 4 Wikimedia requests, stores the result, and answers (about 1 s).
5. If the Worker can't answer, the browser makes the same Wikimedia requests itself.

## What happens when you search

1. `src/ui/SearchBox.tsx` waits until typing pauses for 0.25 s, then asks `/api/search?q=…`.
2. The Worker (`worker/search.ts`, logic in `src/places/search-source.ts`) makes two Wikidata
   requests: the autocomplete search, then the coordinates and fame (number of Wikipedia articles)
   of every match. It drops matches with no location (books, films, teams), puts exact names first,
   and tags countries and states that are on our globe.
3. Picking a result flies the camera there. A country or state opens its own sidebar; any other
   place gets a yellow pin and opens its own sidebar, with its outline lit up if it has one (`src/places/lookup.ts`).
4. If the Worker can't answer, the browser asks Wikidata directly.

## What happens when you save a place

1. The ♡ fills in at once (`src/account/savedPlaces.ts`), and a pin appears on the globe.
2. The browser sends `PUT /api/saved/Q180402` with the place's kind, name and position, plus the
   person's Firebase sign-in token.
3. The Worker checks the token (`worker/auth.ts`) and takes the user ID from it, never from the
   request, so nobody can read or change another person's places. It then writes one row to D1.
4. If anything fails, the heart and pin go back and a short message explains.

Signed out, the heart first opens Google sign-in, then saves once it's done.

## Where things live

| Folder | What it does | Rule |
|---|---|---|
| `src/globe/` | Creates the Cesium viewer: lighting, zoom limits, no tilt | The only React component that touches Cesium |
| `src/layers/` | Draws borders and names on the globe | Cesium code, no React |
| `src/places/` | Place data: names, outlines, sidebar details | No Cesium, no React |
| `src/account/` | Google sign-in | Loaded about 2 s after the page |
| `src/ui/` | Sidebar, account menu, overlays | Never touches Cesium; gets everything through props |
| `worker/` | `/api/*` | Shares `details-source.ts` and `search-source.ts` in `src/places/` with the browser |
| `migrations/` | The database tables, as SQL | Never edit one that has shipped; add a new file |
| `scripts/` | Builds the files in `public/data/` | Run by hand; the results are committed |
| `tests/` | Sign-in checks, saved places, figure formatting | Node's built-in test runner; Node's SQLite stands in for D1 |

## Choices and reasons

### The globe

**CesiumJS, not Three.js, Mapbox or Google's 3D tiles.** Cesium is built for a real-scale Earth:
it streams imagery and terrain and is precise from 40,000 km down to 1.5 km. With Three.js, all of
that would have to be written by hand. The cost is size: about 1.2 MB compressed, most of the app.

**A thin React wrapper of our own.** Cesium manages its own canvas, frame loop and memory, which
doesn't fit React's way of working. `Globe.tsx` creates the viewer, destroys it, and passes
selections in and out. Nothing else in the UI depends on Cesium.

**Draw only when something changes.** Cesium normally redraws 60 times a second. Here a still globe
uses almost no battery. In return, code that changes the scene has to call `requestRender()`.

**Names are HTML, not Cesium labels.** Cesium draws text into a texture, which looked pixelated on
ordinary monitors and on Windows. HTML text is as sharp as the rest of the page. We pay for that by
working out positions and overlaps ourselves (`labels.ts`). When names would overlap, the more
important one wins: countries, then about 250 major cities, then states, then other cities.
Closer than 1,000 km, every city outranks state names, since you're looking at cities by then.
Long country and state names go on two lines, so they fit between their neighbours.
A state's name whose spot is taken, often by its own capital, slides north or south within the state to
the nearest free one (`labelRoom.ts`; `build:places` works out how far each can go).
Saved and searched pins claim their space first, so no name hides under one. State borders and
names start at 4,500 km and city names at 3,000 km, so zooming in shows countries, states, cities.

**Borders are plain lines at sea level.** Cesium's terrain-following lines dropped whole sections,
including part of the US–Mexico border. A sea-level line can look slightly off beside high
mountains, but it is always complete. The States button hides the state lines and names (countries
always show); clicks then open the country. They stay loaded, so turning them back on is instant. The
Cities button does the same for city names. Both choices are kept in the browser's `localStorage`.

**The open place is highlighted using the click outlines.** `highlight.ts` draws from
`state-shapes.json`, already loaded to find what was clicked, so it needs no extra download. A
country is its states put together: an outline two of them share is an inside border and is left
out. These outlines are simplified more than the border lines, so far zoomed in the yellow edge can
run slightly beside the border. From far away the edge is thinner, or it would fill in fjords.

### The data

**Borders and names are prepared ahead of time.** Natural Earth's files are large, so `scripts/`
simplifies them and saves compact TopoJSON. The results are committed, so a build needs no
downloads and can't break because another site is down. State files load only as you zoom in,
and so does `city-places.json` (Natural Earth's populated places: about 7,300 cities and towns,
150 KB compressed). Each city keeps its Wikidata ID, so city sidebars can come later without
rebuilding the data.

**Natural regions and parks have their own outlines.** `scripts/build-areas.mjs` makes
`area-shapes.json` from Natural Earth's regions and US parks: about 950 places, keyed by Wikidata ID
and loaded when a place is first opened. The edges of regions like the Alps are approximate by
nature. It also writes `worker/area-centers.json`, because Wikidata has no location for some of them
(the Andes), and search would otherwise drop them. These places are saved as `attraction`, so the
database didn't need to change. Their details come straight from Wikidata and Wikipedia in the
browser, not through the Worker's cache: any place in Wikidata can be opened, and caching them all
would use up the free plan's daily writes. Clicking the globe still opens countries and states only,
since the Alps cross several of them.

**Rivers and trails are lines.** They open like natural regions, but light up as a glowing line, drawn
simpler and thinner the higher the camera is, or their bends would clump into a smear.
`scripts/build-rivers.mjs` makes `river-lines.json` from Natural Earth, whose rivers have no Wikidata
IDs: each is matched to the river in Wikidata with the same name whose source or mouth is on the line.
`scripts/build-trails.mjs` makes `trail-lines.json`, the Camino de Santiago's routes, from
OpenStreetMap: `TRAILS` in that script lists them, and another famous trail needs only a line there.
OpenStreetMap's own list of Camino routes skips Germany and its neighbors, so the script also finds
routes there by their local names ("Jakobsweg"), leaving out detours and small isolated loops.
It also writes `src/places/trails.json`, the names people search for ("del camino"), since Wikidata
misses many and has no location for some. OpenStreetMap's license (ODbL) asks for the credit on the
globe and for `trail-lines.json` to stay under the same license.

**Wikidata IDs tie everything together.** Each place keeps its Wikidata ID. The same ID finds its
facts, article, photos and attractions, and will identify saved places. 257 of the 4,589 states and
provinces have no ID and show only basic facts.

**Attractions are built ahead of time too.** Asking Wikidata for "most visited places in Ohio" is far
too slow to do on a click, so `build:attractions` does it for the whole world at once. Countries
without visitor numbers list famous places instead, ranked by how many Wikipedia languages cover them.

**Facts are loaded live, not stored.** Populations and leaders change, so they come from Wikidata and
are at most a week old. The cost is that a mistake on Wikidata shows up here too.

### The server

**Cloudflare Workers.** One push to GitHub deploys the site and the API together, on one address, so
there is no cross-site setup. It runs on the free plan.

**A shared cache in KV.** Without it, every visitor would make the same Wikimedia requests and some
would be turned away for asking too often. KV rather than Cloudflare's Cache API, which does nothing
on `workers.dev` addresses.

**The loader runs in both places.** `details-source.ts` avoids anything only a browser or only a
Worker has. So the site survives a Worker problem, and `npm run dev` works without one.

**The Worker only answers for places on the globe.** `worker/place-ids.json` lists them. Otherwise
anyone could request millions of unrelated Wikidata items and use up the free daily cache writes.

**Search is not cached in KV.** Typing produces many different queries, and KV's free daily writes
are better spent on place details. Browsers keep each answer for a day, and Wikidata's search is
built for this kind of use. Search uses Wikidata rather than a map service because its IDs are the
ones the sidebar and saved places already use, and it needs no key. It misses small local places
(a café, a local trail); those would come from an OpenStreetMap-based service later.

### Accounts

**Firebase for sign-in only.** Passwords and Google's sign-in flow are easy to get wrong, so Firebase
handles them. It answers one question: who is this?

**The Worker checks sign-ins itself.** Firebase's server library needs Node, which Workers aren't.
`worker/auth.ts` checks the token's signature against Google's public keys, then its project, issuer
and dates. `tests/auth.test.mjs` tries the ways of faking one.

**Saved places live in Cloudflare D1, with plain SQL.** The data belongs next to the code that uses
it, not in a second company's database. A few tables and short queries don't need an ORM; the
tests run the real SQL against SQLite instead.

**The Worker sets up its own tables.** The first request after a deploy runs any file in
`migrations/` that hasn't run yet, and records it in `schema_migrations`. The usual tool,
`wrangler d1 migrations apply`, would need an extra step in Cloudflare's deploy settings. The cost
is that a migration must be safe to run twice, because two Worker instances may start together.

**Saving shows at once.** The heart and pin change before the server answers, and change back if
it fails. Waiting a fraction of a second on every click would make the button feel broken.

**Each saved place keeps its own name and position.** The list and the pins draw without loading
any place data, and a saved place still works if the data files change. Each person can save up
to 500.

**Deleting an account deletes its data first.** The browser asks the Worker to remove the saved
places, then deletes the Firebase account. If the first step fails, the account stays, so the
person can try again rather than leave data behind that nobody can reach.

## Security

**Nothing in the browser is secret.** The Cesium token and Firebase values are visible to anyone who
looks, as their makers intend. What protects them is restriction: allowed site addresses for the
Cesium token, and authorized domains for Firebase sign-in. They still stay out of git, so they can be
changed without a commit. The Firebase project ID is in `wrangler.jsonc` because the Worker needs it.

**A truly secret key would go in the Worker**, as a Cloudflare secret, never in a `VITE_` variable.
Everything named `VITE_` ends up in the public JavaScript.

**Other protections**
- Text from Wikipedia and Wikidata is shown as plain text, never as HTML.
- `public/_headers` stops other sites from framing the page and browsers from guessing file types.
- API errors are logged on the server; visitors get a short message without internal details.
- Saved-place requests are checked: Wikidata ID format, one of three kinds, name length, valid
  coordinates, and size. All SQL uses bound parameters, never text pasted into the query.
- The API uses a token header rather than cookies, so other sites can't make requests as a
  signed-in visitor.

**Not done yet:** a full Content Security Policy, which would limit where scripts can load from.
Cesium and Google sign-in both need exceptions, so it needs careful testing first.

## Known limits

- Places opened from search or saved places are centered beside the sidebar, but a place clicked
  on the globe can still end up partly behind it.
- Search finds places Wikidata knows with a location: landmarks, cities, parks, natural features.
  Small local businesses and trails are often missing.
  Only the larger rivers, and the Camino's routes, have a path to light up; others just get a pin. A searched country is always viewed from
  6,000 km, which is far for very small ones such as Vatican City.
- City names aren't clickable yet. Natural Earth lists more towns in North America and Europe
  than in Africa or Central Asia, and none smaller than a town.
- Search only matches names, so "Mansfield" finds Mansfield, Ohio but "Mansfield Ohio" finds nothing.
- States and provinces without visitor numbers have no attractions list.
- Cesium ion's free plan is for non-commercial use and has monthly limits.
- The first visitor to open a place each week waits about a second.

## When you change something

- **The shape or wording of place details, or `attractions.json`:** raise `DETAILS_FORMAT` in
  `src/places/details-source.ts`, or visitors keep seeing the old version.
- **Places or their IDs:** run `npm run build:places`, which also updates the Worker's list.
- **The database:** add a new file to `migrations/` (`0002_…sql`), list it in `MIGRATIONS` in
  `worker/index.ts`, and make it safe to run twice.
- **A new environment variable:** add it to `.env.example`, `.env.local`, and Cloudflare's *Build*
  variables. Runtime variables don't reach the browser code.
