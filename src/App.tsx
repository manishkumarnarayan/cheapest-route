import { MotionConfig, motion } from 'motion/react'
import { useCallback, useMemo, useRef, useState } from 'react'
import AnimatedRupees from './components/AnimatedRupees'
import Itinerary from './components/Itinerary'
import MapView from './components/MapView'
import PassLadder from './components/PassLadder'
import TripFields from './components/TripFields'
import { cities, roads } from './data/network'
import { searchTrace, solve } from './lib/dijkstra'
import { distance, duration, rupees } from './lib/format'
import { useMediaQuery, useViewport } from './lib/hooks'
import type { Settled } from './lib/types'

const network = { cities, roads }

/** Side panel on desktops and sideways phones, bottom sheet everywhere else. */
const WIDE_QUERY = '(min-width: 900px), (min-width: 640px) and (orientation: landscape)'

function Brand() {
  return (
    <header className="brand">
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="9" />
        <path d="M9 23C9 13 23 19 23 9" />
      </svg>
      <h1>Tollwise</h1>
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
  const [trip, setTrip] = useState({ from: 'delhi', to: 'mumbai' })
  const [passes, setPasses] = useState(2)
  const [rate, setRate] = useState(7)
  const [replay, setReplay] = useState<Settled[] | null>(null)
  const [step, setStep] = useState(0)
  const [open, setOpen] = useState(false)
  const panned = useRef(false)

  const { width, height } = useViewport()
  const wide = useMediaQuery(WIDE_QUERY)
  const collapsed = Math.round(Math.min(430, height * (height < 640 ? 0.5 : 0.52)))
  const panelWidth = width < 1000 ? 348 : 392
  const sheetHeight = wide ? height - 32 : open ? Math.round(height * 0.86) : collapsed

  const solution = useMemo(() => solve(network, trip.from, trip.to, rate), [trip, rate])
  const route = solution.routes[passes]
  const withoutPasses = solution.routes[0]
  const saving = route && withoutPasses ? withoutPasses.cost - route.cost : 0

  // The map keeps clear of whatever covers it. An opened sheet is ignored.
  const padding = wide
    ? { top: 80, right: 64, bottom: 44, left: panelWidth + 56 }
    : { top: 108, right: 36, bottom: collapsed + 40, left: 36 }

  const pick = useCallback((role: 'from' | 'to', city: string) => {
    setReplay(null)
    setTrip((t) => {
      const other = role === 'from' ? 'to' : 'from'
      // Choosing the city already used at the other end swaps the two.
      return t[other] === city ? { from: t.to, to: t.from } : { ...t, [role]: city }
    })
  }, [])

  const toggleReplay = () => {
    setStep(0)
    setOpen(false)
    setReplay(replay ? null : searchTrace(solution, trip.to, passes))
  }

  return (
    <MotionConfig reducedMotion="user">
      <main
        className={wide ? 'app is-wide' : 'app is-narrow'}
        style={
          { '--sheet': `${collapsed}px`, '--panel': `${panelWidth}px` } as React.CSSProperties
        }
      >
        <MapView
          from={trip.from}
          to={trip.to}
          route={route}
          replay={replay}
          padding={padding}
          onPick={pick}
          onReplayStep={setStep}
          onReplayEnd={() => setReplay(null)}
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
            <TripFields
              from={trip.from}
              to={trip.to}
              onPick={pick}
              onSwap={() => {
                setReplay(null)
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
                    <p className={saving > 0 ? 'saving' : 'meta'}>
                      {saving > 0
                        ? `Passes save ${rupees(saving)}`
                        : passes === 0
                          ? 'Cheapest price with no passes'
                          : 'Same price as with no passes'}
                    </p>
                  </div>
                  <button type="button" className="replay" onClick={toggleReplay}>
                    {replay ? 'Stop replay' : 'Replay search'}
                    <small aria-live="off">
                      {replay ? `${step} of ${replay.length} states` : 'See Dijkstra work'}
                    </small>
                  </button>
                </section>

                <PassLadder
                  routes={solution.routes}
                  passes={passes}
                  onChange={(k) => {
                    setReplay(null)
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
                      setReplay(null)
                      setRate(Number(e.target.value))
                    }}
                  />
                </div>

                <Itinerary route={route} />
                <p className="fine">
                  Roads, distances, speeds and tolls are sample data. Do not use them to plan a real
                  journey.
                </p>
              </>
            ) : (
              <p className="block meta">No road connects these cities. Choose another destination.</p>
            )}
          </div>
        </motion.aside>
      </main>
    </MotionConfig>
  )
}
