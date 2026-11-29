# Tollwise

Finds the cheapest road trip when you hold a limited number of **free toll passes**.
Each pass cancels the toll on one road. The app picks the roads and decides where
to spend the passes at the same time.

> All road links, road types, distances, speeds and toll prices are **sample data**
> made for a hackathon. City positions are approximate and the road curves are
> schematic. Do not use the app to plan a real journey.

## Coverage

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
npm test          # solver tests
npm run build     # type-check and production build into dist/
npm run preview   # serve the production build
```

## Stack

React and TypeScript, Vite, [Motion](https://motion.dev), MapLibre GL JS, and the
[OpenFreeMap](https://openfreemap.org) dark style
(`https://tiles.openfreemap.org/styles/dark`, no API key). If the style cannot be
fetched, the app falls back to a plain dark background and still draws the roads.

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
coverage, connectivity and pricing of the data.

## Project layout

```
src/
  data/network.ts      sample cities, roads and tolls (edit this)
  lib/dijkstra.ts      the solver (no React, easy to test)
  lib/heap.ts          binary min-heap
  components/          map, pass selector, trip fields, itinerary
  App.tsx              state and layout
  styles.css           theme and responsive rules
```

## Design trade-offs

- **Search in the browser.** 153 cities need no server. A national road network
  would need a backend and speed-up techniques such as contraction hierarchies.
- **A pass covers one road segment,** whatever its price. Real passes may be tied
  to a plaza, an operator or a time period.
- **Price is the only goal.** Driving time is shown but not optimised.
- **HTML map labels** keep the typography consistent and work without map fonts.
  MapLibre symbol layers would scale better to thousands of places.

## Deploy

On Vercel, import the repository and keep the detected Vite settings
(build `npm run build`, output `dist`).

## Credits

Map data © OpenStreetMap contributors, tiles by OpenFreeMap, schema by OpenMapTiles.
Typeface: Overpass.
