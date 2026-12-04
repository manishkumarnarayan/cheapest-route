import { MotionConfig, motion } from 'motion/react'
import { useCallback, useMemo, useRef, useState } from 'react'
import AnimatedRupees from './components/AnimatedRupees'
import Itinerary from './components/Itinerary'
import MapView from './components/MapView'
import ModeSwitch, { type Mode } from './components/ModeSwitch'
import PassLadder from './components/PassLadder'
import TripFields from './components/TripFields'
import { cities, roads } from './data/network'
import { searchTrace, solve } from './lib/dijkstra'
import { distance, duration, rupees } from './lib/format'
import { useMediaQuery, useViewport } from './lib/hooks'
import { END, START, buildNetwork } from './lib/live/graph'
import { useLiveRoads, useServices } from './lib/live/useLiveRoads'
import { viewLink } from './nav'
import { cityPlace } from './lib/places'
import { legRows, liveRows } from './lib/stretches'
import type { Network, Place, Settled } from './lib/types'

const sample: Network = { cities, roads }

/** Side panel on desktops and sideways phones, bottom sheet everywhere else. */
const WIDE_QUERY = '(min-width: 900px), (min-width: 640px) and (orientation: landscape)'

function Brand() {
  return (
    <header className="brand">
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="9" />
        <path d="M9 23C9 13 23 19 23 9" />
      </svg>
      <h1>
        <a {...viewLink('/')} aria-label="Tollwise, back to the home page">
          Tollwise
        </a>
      </h1>
      <span className="demo">Demo toll prices</span>
    </header>
  )
}

function Legend() {
  return (
    <ul className="legend" aria-label="Map key">
      <li className="key-route">Route</li>
      <li className="key-pass">Pass used</li>
      <li className="key-toll">Toll road</li>
      <li className="key-free">Free road</li>
    </ul>
  )
}

export default function App() {
  const [trip, setTrip] = useState<{ from: Place; to: Place }>(() => ({
    from: cityPlace('delhi'),
    to: cityPlace('mumbai'),
  }))
  const [mode, setMode] = useState<Mode>('live')
  const [passes, setPasses] = useState(2)
  const [rate, setRate] = useState(7)
  // A replay belongs to the roads it was recorded on.
  const [search, setSearch] = useState<{ network: Network; states: Settled[] } | null>(null)
  const [step, setStep] = useState(0)
  const [open, setOpen] = useState(false)
  const panned = useRef(false)

  const { width, height } = useViewport()
  const wide = useMediaQuery(WIDE_QUERY)
  const collapsed = Math.round(Math.min(430, height * (height < 640 ? 0.5 : 0.52)))
  const panelWidth = width < 1000 ? 348 : 392
  const sheetHeight = wide ? height - 32 : open ? Math.round(height * 0.86) : collapsed

  const services = useServices()
  const liveAvailable = services?.osrm !== null
  const wantsLive = mode === 'live' && liveAvailable
  const fetched = useLiveRoads(services?.osrm ?? null, trip.from, trip.to, wantsLive)
  // If the routing server cannot be reached, the sample map stands in.
  const failed = wantsLive && fetched.status === 'error'
  const live = wantsLive && !failed
  const finding = live && fetched.status === 'loading'

  const endsOnly = useMemo(() => buildNetwork([], trip.from, trip.to), [trip])
  const network = live ? (fetched.network ?? endsOnly) : sample
  const fromId = live ? START : trip.from.cityId
  const toId = live ? END : trip.to.cityId

  const solution = useMemo(
    () => (fromId && toId ? solve(network, fromId, toId, rate) : null),
    [network, fromId, toId, rate],
  )
  const route = solution?.routes[passes] ?? null
  const withoutPasses = solution?.routes[0]
  const saving = route && withoutPasses ? withoutPasses.cost - route.cost : 0
  const rows = useMemo(
    () => (route ? (live ? liveRows(route.legs) : legRows(route.legs, network.cities)) : []),
    [route, live, network],
  )
  const replay = search?.network === network ? search.states : null
  const untolled =
    live && !finding && network.roads.length > 0 && network.roads.every((r) => r.toll === 0)

  // The map keeps clear of whatever covers it. An opened sheet is ignored.
  const padding = wide
    ? { top: 80, right: 64, bottom: 44, left: panelWidth + 56 }
    : { top: 108, right: 36, bottom: collapsed + 40, left: 36 }

  const pick = useCallback((role: 'from' | 'to', place: Place) => {
    setSearch(null)
    setTrip((t) => {
      const other = role === 'from' ? 'to' : 'from'
      // Choosing the place already used at the other end swaps the two.
      return t[other].id === place.id ? { from: t.to, to: t.from } : { ...t, [role]: place }
    })
  }, [])

  const toggleReplay = () => {
    setStep(0)
    setOpen(false)
    setSearch(
      replay || !solution || !toId
        ? null
        : { network, states: searchTrace(solution, toId, passes) },
    )
  }

  const changeMode = (next: Mode) => {
    setSearch(null)
    setMode(next)
    if (next === 'live' && failed) fetched.retry()
  }

  const progress = `${fetched.done} of ${fetched.total} searches done`

  return (
    <MotionConfig reducedMotion="user">
      <main
        className={wide ? 'app is-wide' : 'app is-narrow'}
        style={
          { '--sheet': `${collapsed}px`, '--panel': `${panelWidth}px` } as React.CSSProperties
        }
      >
        <MapView
          network={network}
          live={live}
          from={fromId}
          to={toId}
          route={route}
          replay={replay}
          padding={padding}
          onPick={(role, city) => pick(role, cityPlace(city))}
          onReplayStep={setStep}
          onReplayEnd={() => setSearch(null)}
        />

        {wide ? (
          <div className="keybar glass" data-obstacle>
            <Legend />
          </div>
        ) : (
          <>
            <div className="topbar glass" data-obstacle>
              <Brand />
              <Legend />
            </div>
            {/* Stands in for the resting sheet, so no name ends up half under it. */}
            <div className="sheet-footprint" aria-hidden="true" data-obstacle />
          </>
        )}

        <motion.aside
          className="panel glass"
          initial={false}
          animate={{ height: sheetHeight }}
          transition={{ type: 'spring', stiffness: 320, damping: 34 }}
          aria-label="Trip planner"
          data-obstacle={wide || undefined}
        >
          {wide ? (
            <Brand />
          ) : (
            <motion.button
              type="button"
              className="handle"
              aria-expanded={open}
              aria-label={open ? 'Show more of the map' : 'Show full trip details'}
              onPointerDown={() => (panned.current = false)}
              onPanStart={() => (panned.current = true)}
              onPanEnd={(_, info) => {
                if (Math.abs(info.offset.y) > 24) setOpen(info.offset.y < 0)
              }}
              onClick={() => !panned.current && setOpen((o) => !o)}
            >
              <span />
            </motion.button>
          )}

          <div className="panel-body">
            <ModeSwitch
              mode={live ? 'live' : 'sample'}
              liveAvailable={liveAvailable}
              onChange={changeMode}
            />
            {failed && (
              <div className="notice" role="alert">
                <span>Live roads could not be loaded. Showing “Cheapest toll route” instead.</span>
                <button type="button" onClick={fetched.retry}>
                  Try again
                </button>
              </div>
            )}
            <TripFields
              from={trip.from}
              to={trip.to}
              search={live ? (services?.nominatim ?? null) : null}
              onPick={pick}
              onSwap={() => {
                setSearch(null)
                setTrip((t) => ({ from: t.to, to: t.from }))
              }}
            />

            {route ? (
              <>
                <section className="block summary" aria-label="Cheapest total">
                  <div>
                    <p className="total">
                      <AnimatedRupees value={route.cost} />
                    </p>
                    <p className="meta">
                      {distance(route.km)}, about {duration(route.hours)}
                    </p>
                    <p className={saving >= 1 ? 'saving' : 'meta'}>
                      {saving >= 1
                        ? `Passes save ${rupees(saving)}`
                        : passes === 0
                          ? 'Cheapest price with no passes'
                          : 'Same price as with no passes'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="replay"
                    onClick={toggleReplay}
                    disabled={finding}
                  >
                    {replay ? 'Stop replay' : 'Replay search'}
                    <small aria-live="off">
                      {replay
                        ? `${step} of ${replay.length} states`
                        : finding
                          ? 'After roads load'
                          : 'See Dijkstra work'}
                    </small>
                  </button>
                </section>
                {finding && (
                  <p className="notice" role="status">
                    <i className="spinner" aria-hidden="true" />
                    <span>Checking more roads, {progress}. The price may still drop.</span>
                  </p>
                )}
                {untolled && (
                  <p className="notice" role="status">
                    No toll charges on these roads, so a pass has nothing to cancel. Try a longer
                    trip or “Cheapest toll route”.
                  </p>
                )}
              </>
            ) : (
              <p className="block meta status" role="status">
                {finding ? (
                  <>
                    <i className="spinner" aria-hidden="true" />
                    <span>Finding roads. {fetched.total > 0 ? `${progress}.` : 'Asking OSRM.'}</span>
                  </>
                ) : !solution ? (
                  '“Cheapest toll route” only covers the listed cities. Choose listed cities for both ends.'
                ) : (
                  'No road route found between these places. Choose another start or destination.'
                )}
              </p>
            )}

            {route && solution && (
              <>
                <PassLadder
                  routes={solution.routes}
                  passes={passes}
                  covers={live ? 'one toll charge' : 'the toll on one road'}
                  onChange={(k) => {
                    setSearch(null)
                    setPasses(k)
                  }}
                />

                <div className="block fuel">
                  <label htmlFor="fuel">
                    <span>Fuel cost per km</span>
                    <output htmlFor="fuel">{rate ? `₹${rate}` : 'Tolls only'}</output>
                  </label>
                  <input
                    id="fuel"
                    type="range"
                    min={0}
                    max={15}
                    step={0.5}
                    value={rate}
                    style={{ '--fill': `${(rate / 15) * 100}%` } as React.CSSProperties}
                    onChange={(e) => {
                      setSearch(null)
                      setRate(Number(e.target.value))
                    }}
                  />
                </div>

                <Itinerary route={route} rows={rows} />
              </>
            )}

            <p className="fine">
              {live
                ? 'Roads, distances and driving times come from OpenStreetMap through OSRM. Tolls are made up, both the prices and the places: a charge every 35 to 55 km or so on national highways, expressways and roads tagged as tolled. Only a few candidate roads are compared, so a cheaper way may exist. Do not use this to plan a real journey.'
                : 'Roads, distances, speeds and tolls are sample data. Do not use them to plan a real journey.'}
            </p>
          </div>
        </motion.aside>
      </main>
    </MotionConfig>
  )
}
