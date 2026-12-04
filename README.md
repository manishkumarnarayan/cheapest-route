# Tollwise

Finds the cheapest road trip when you hold a limited number of **free toll passes**.
Each pass cancels the toll on one road. The app picks the roads and decides where
to spend the passes at the same time.

> **All toll prices are made up** for a hackathon. Do not use the app to plan a
> real journey.

## Two sources of roads

| | Live roads (default) | Cheapest toll route (sample map) |
| --- | --- | --- |
| Places | the listed cities, plus any place in India found by search | the listed cities |
| Roads, distances, times | OpenStreetMap, routed by [OSRM](https://project-osrm.org) | invented for the demo; curves are schematic |
| Where tolls are | assumed: national highways, expressways, and roads OSRM marks as `toll` or `motorway` | chosen by hand |
| Toll prices | invented, ₹80 to ₹160 roughly every 35 to 55 km | invented, per road |
| Needs the network | yes | only for the basemap |

If the routing server cannot be reached, the app switches to the sample map and
offers to try again.

## How live routing works

OSRM answers "what is the fastest route?", not "what is cheapest with two free
passes?". So it only **proposes roads**, and our Dijkstra chooses among them.

1. Up to four requests per trip: the direct route with alternatives, a route that
   avoids tolls, and a route through a large town on each side of the straight line.
2. Where the replies use the same stretch of road, they share edges. This gives one
   small directed graph, so the solver can start on one route and finish on another.
3. A stretch counts as tolled if its road number is a national highway or expressway
   (`NH`, `NE`), or if OSRM marks it `toll` or `motorway`. A toll charge is placed
   where a tolled stretch crosses a half-degree grid line. Each charge starts a new
   edge, so one pass cancels one charge.
4. The same free-pass Dijkstra runs on that graph.

Limitations, worth saying out loud in a demo:

- The answer is the cheapest among the **candidate roads**, not among all roads in
  India. A cheaper way may exist.
- Where routes are joined, turn restrictions are not re-checked.
- Toll locations are an assumption, not real plazas. Some national highway stretches
  are free in reality, and some state roads charge.
- Fuel cost is distance times your rate. Traffic is ignored.

## The public servers and their rules

Addresses live in [`public/services.json`](public/services.json). Change one to use
another server, or set it to `null` to switch that feature off. A static host such as
Vercel needs a redeploy for the edit to take effect, but no code change.

```json
{
  "nominatim": "https://nominatim.openstreetmap.org",
  "osrm": "https://router.project-osrm.org"
}
```

**Nominatim** (place search) is governed by the
[Nominatim Usage Policy](https://operations.osmfoundation.org/policies/nominatim/).
Read it before deploying. Whoever runs the site is responsible for following it, and
access can be withdrawn. In particular:

| Rule | What the app does |
| --- | --- |
| No search-as-you-type | searches only when the form is submitted |
| At most 1 request per second, **counting all users of the app** | spaces requests 1.1 s apart *within one browser tab only* |
| Cache results | keeps the last 60 searches in the browser |
| Identify the app | the browser sends the site address as the Referer |
| Credit OpenStreetMap | shown under the results and on the map |
| No personal or confidential data | the search box asks people not to enter personal addresses |
| No bulk or systematic queries | one query for each submitted search |
| Be able to switch services | `services.json` |

**OSRM** (routing) uses the project's demo server, which also asks for at most one
request per second, no heavy use, attribution and a "Fix the map" link
([details](https://map.project-osrm.org/about.html)). It comes with no uptime
promise.

The per-tab limit is fine for a hackathon demo with a few visitors. It cannot enforce
a limit across visitors. For real traffic, put a small proxy with a shared cache and
rate limiter in front, or use your own or a commercial server. The trade-off is a
backend to run, which this static site otherwise avoids.

## Sample map coverage

153 cities and 258 roads (119 of them tolled) across all 28 states and the six
union territories reachable by road. Andaman and Nicobar Islands and Lakshadweep
have no road to the mainland, so they are not included.

The basemap's border lines are hidden, because OpenStreetMap draws disputed
borders by control on the ground, which differs from India's official map.

## Run it

Needs Node.js 22.12+ (22 LTS) or 24.

```bash
npm install
npm run dev       # http://localhost:5173
npm test          # solver, data and live-routing tests (no network needed)
npm run build     # type-check and production build into dist/
npm run preview   # serve the production build
```

## Stack

React and TypeScript, Vite, [Motion](https://motion.dev), MapLibre GL JS, and the
[OpenFreeMap](https://openfreemap.org) dark style
(`https://tiles.openfreemap.org/styles/dark`, no API key). If the style cannot be
fetched, the app falls back to a plain dark background and still draws the roads.
Place search is [Nominatim](https://nominatim.org) and live routing is OSRM.

## How the algorithm works

Ordinary Dijkstra keeps one best cost per city. With passes that loses information:
arriving somewhere at a higher cost but with more passes left can win later.

So the search state is `(city, passes used)`. From each state, for every road:

| Move | Cost added | Next state |
| --- | --- | --- |
| Pay the toll | fuel + toll | same number of passes used |
| Use a pass (toll roads only) | fuel | one more pass used |

All costs are non-negative, so Dijkstra's guarantee still holds on this layered
graph. With `V` cities, `E` roads and `K` passes:

- Time: `O((K+1)(V+E) log((K+1)V))`
- Space: `O((K+1)(V+E))`

One run with `K = 5` also answers every smaller pass count, which is what draws the
bar selector: the answer for "at most k passes" is the best of layers `0..k`.

Ties on price are broken by shorter distance, then by fewer passes.

### Why not just waive the biggest tolls?

A tempting shortcut is to find the cheapest route without passes, then waive its
largest tolls. It is wrong because passes can make a different route cheaper. On
the sample map with 2 passes and fuel at ₹7/km, that shortcut costs more than the
optimum for 3,260 of the 11,628 city pairs (28%).

## Tests

`src/lib/dijkstra.test.ts` compares the solver with a brute-force search (every
simple path, waiving its `k` largest tolls) on 2000 random networks for 0 to 5
passes, and checks that route totals add up for a spread of city pairs on the sample map. `src/data/network.test.ts` checks
coverage, connectivity and pricing of the data. `src/lib/live/live.test.ts` covers
the graph built from OSRM replies, request spacing, caching and failures, using fake
replies.

## Project layout

```
src/
  Root.tsx             switches between the two views with react-dom
  nav.ts               view routing: `/` is the landing page, `/planner` is the app
  landing/             landing page, with a small sample and live planner (SVG, no map tiles)
  PlannerView.tsx      the planner, loaded only when opened (it carries MapLibre)
  data/network.ts      sample cities, roads and tolls (edit this)
  lib/dijkstra.ts      the solver (no React, easy to test)
  lib/heap.ts          binary min-heap
  lib/live/            Nominatim, OSRM, rate limiting, graph building
  lib/stretches.ts     rows of the "Your route" list
  components/          map, pass selector, trip fields, itinerary
  App.tsx              state and layout
  styles.css           theme and responsive rules
```

## Design trade-offs

- **Search in the browser.** Both graphs are small, so no server is needed. Solving
  over every road in India would need a backend and speed-up techniques such as
  contraction hierarchies.
- **A pass covers one toll charge** (live) or one road (sample), whatever its price.
  Real passes may be tied to a plaza, an operator or a time period.
- **Price is the only goal.** Driving time is shown but not optimised.
- **HTML map labels** keep the typography consistent and work without map fonts.
  MapLibre symbol layers would scale better to thousands of places.

## Deploy

On Vercel, import the repository and keep the detected Vite settings
(build `npm run build`, output `dist`). `vercel.json` sends `/planner` to the same
page, so the address works when opened directly or reloaded.

The landing page is the first view. The planner opens from its buttons without a
reload, and the Tollwise name in the planner leads back.

## Credits

Map data © OpenStreetMap contributors, tiles by OpenFreeMap, schema by OpenMapTiles.
Search by Nominatim, routing by OSRM.
Typeface: Overpass.
