# Architecture

How Earth Explorer is put together, and why. For running it, see [README.md](README.md).

## The short version

```mermaid
flowchart LR
  subgraph Browser
    UI[React UI<br/>sidebar, account menu]
    Globe[Globe<br/>CesiumJS]
  end
  subgraph Cloudflare
    Static[Static files<br/>app + border and place data]
    Worker[Worker<br/>/api/*]
    KV[(Workers KV<br/>place details, one week)]
  end
  Ion[Cesium ion<br/>imagery + terrain]
  Wiki[Wikidata, Wikipedia,<br/>Wikimedia Commons]
  Firebase[Firebase Auth<br/>Google sign-in]

  UI <-->|props| Globe
  Globe --> Ion
  Globe --> Static
  UI -->|place details| Worker
  UI -->|sign in| Firebase
  Worker --> KV
  Worker -->|not cached yet| Wiki
  UI -.->|if the Worker fails| Wiki
```

The site is mostly static files. The globe runs entirely in the browser. One small Worker does the
two jobs a browser shouldn't: sharing cached place details between visitors, and checking who is
signed in.

## What happens when you click a place

1. Cesium turns the click into a longitude and latitude. If it landed on a name, that's the place.
   Otherwise `src/places/regions.ts` finds which country or state outline contains the point.
2. The globe tells React through `onSelectPlace`. React opens the sidebar, and the camera centers
   on the place.
3. `src/places/details.ts` asks the Worker for `/api/place/Q30?kind=country` (`Q30` is the
   Wikidata ID of the United States).
4. The Worker answers from KV if anyone opened that place in the past week (about 0.15 s).
   Otherwise it makes 3 to 4 Wikimedia requests, stores the result, and answers (about 1 s).
5. If the Worker can't answer, the browser makes the same Wikimedia requests itself.

## Where things live

| Folder | What it does | Rule |
|---|---|---|
| `src/globe/` | Creates the Cesium viewer: lighting, zoom limits, no tilt | The only React component that touches Cesium |
| `src/layers/` | Draws borders and names on the globe | Cesium code, no React |
| `src/places/` | Place data: names, outlines, sidebar details | No Cesium, no React |
| `src/account/` | Google sign-in | Loaded about 2 s after the page |
| `src/ui/` | Sidebar, account menu, overlays | Never touches Cesium; gets everything through props |
| `worker/` | `/api/*` | Shares `src/places/details-source.ts` with the browser |
| `scripts/` | Builds the files in `public/data/` | Run by hand; the results are committed |
| `tests/` | Sign-in checks and figure formatting | Node's built-in test runner |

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
working out positions and overlaps ourselves (`labels.ts`).

**Borders are plain lines at sea level.** Cesium's terrain-following lines dropped whole sections,
including part of the US–Mexico border. A sea-level line can look slightly off beside high
mountains, but it is always complete.

### The data

**Borders and names are prepared ahead of time.** Natural Earth's files are large, so `scripts/`
simplifies them and saves compact TopoJSON. The results are committed, so a build needs no
downloads and can't break because another site is down. State files load only as you zoom in.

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

### Accounts

**Firebase for sign-in only.** Passwords and Google's sign-in flow are easy to get wrong, so Firebase
handles them. It answers one question: who is this?

**The Worker checks sign-ins itself.** Firebase's server library needs Node, which Workers aren't.
`worker/auth.ts` checks the token's signature against Google's public keys, then its project, issuer
and dates. `tests/auth.test.mjs` tries the ways of faking one.

**Planned: saved places in Cloudflare D1, with plain SQL.** The data belongs next to the code that
uses it, not in a second company's database. Two or three tables don't need an ORM.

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

**Not done yet:** a full Content Security Policy, which would limit where scripts can load from.
Cesium and Google sign-in both need exceptions, so it needs careful testing first.

## Known limits

- On a wide screen, a selected place can end up partly behind the sidebar; on a phone, behind the sheet.
- States and provinces without visitor numbers have no attractions list.
- Cesium ion's free plan is for non-commercial use and has monthly limits.
- The first visitor to open a place each week waits about a second.

## When you change something

- **The shape or wording of place details, or `attractions.json`:** raise `CACHE_FORMAT` in
  `worker/index.ts`, or visitors keep seeing the old version for up to a week.
- **Places or their IDs:** run `npm run build:places`, which also updates the Worker's list.
- **A new environment variable:** add it to `.env.example`, `.env.local`, and Cloudflare's *Build*
  variables. Runtime variables don't reach the browser code.
