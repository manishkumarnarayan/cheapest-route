import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { cities, roads } from '../data/network'
import { searchTrace, solve } from '../lib/dijkstra'
import { distance, rupees } from '../lib/format'
import { END, START, buildNetwork } from '../lib/live/graph'
import { searchPlaces } from '../lib/live/nominatim'
import { useLiveRoads, useServices } from '../lib/live/useLiveRoads'
import { cityPlace, cityPlaces } from '../lib/places'
import { legRows, liveRows } from '../lib/stretches'
import type { Network, Place, Settled } from '../lib/types'
import SvgMap from './SvgMap'

type Mode = 'sample' | 'live'

const sample: Network = { cities, roads }
const sortedCities = [...cityPlaces].sort((a, b) => a.name.localeCompare(b.name))
const MODES: [Mode, string][] = [
  ['sample', 'Cheapest toll route'],
  ['live', 'Live roads'],
]
const compact = (n: number) => `₹${(n / 1000).toFixed(1)}k`

/** Counts from the old total to the new one. */
function Count({ value }: { value: number }) {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const start = performance.now()
    const begin = from.current
    let frame = 0
    const tick = (now: number) => {
      const k = still ? 1 : Math.min(1, (now - start) / 450)
      const current = begin + (value - begin) * (1 - Math.pow(1 - k, 3))
      from.current = current
      setShown(current)
      if (k < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [value])
  return (
    <>
      <span aria-hidden="true">{rupees(shown)}</span>
      <span className="sr">{rupees(value)}</span>
    </>
  )
}

type Found =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'done'; places: Place[] }

export default function HeroPlanner() {
  const [mode, setMode] = useState<Mode>('sample')
  const [trip, setTrip] = useState<{ from: Place; to: Place }>(() => ({
    from: cityPlace('delhi'),
    to: cityPlace('mumbai'),
  }))
  const [passes, setPasses] = useState(2)
  const [rate, setRate] = useState(7)
  const [extras, setExtras] = useState<Place[]>([])
  const [next, setNext] = useState<'from' | 'to'>('from')
  const [replay, setReplay] = useState<{ key: number; states: Settled[] } | null>(null)
  const [found, setFound] = useState<Found>({ status: 'idle' })
  const request = useRef<AbortController>(null)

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
    () => (fromId && toId && fromId !== toId ? solve(network, fromId, toId, rate) : null),
    [network, fromId, toId, rate],
  )
  const route = solution?.routes[passes] ?? null
  const rows = useMemo(
    () => (route ? (live ? liveRows(route.legs) : legRows(route.legs, network.cities)) : []),
    [route, live, network],
  )
  const untolled =
    live && !finding && network.roads.length > 0 && network.roads.every((r) => r.toll === 0)

  const pick = (role: 'from' | 'to', place: Place) => {
    setReplay(null)
    setTrip((t) => {
      const other = role === 'from' ? 'to' : 'from'
      // Choosing the place already used at the other end swaps the two.
      return t[other].id === place.id ? { from: t.to, to: t.from } : { ...t, [role]: place }
    })
  }
  const choose = (role: 'from' | 'to', place: Place) => {
    if (!place.cityId) setExtras((list) => (list.some((p) => p.id === place.id) ? list : [place, ...list]))
    pick(role, place)
  }
  const options = [...extras, ...sortedCities]
  const placeById = (id: string) => options.find((p) => p.id === id)

  const swap = () => {
    setReplay(null)
    setTrip((t) => ({ from: t.to, to: t.from }))
  }
  const changeMode = (value: Mode) => {
    setReplay(null)
    setMode(value)
    if (value === 'live' && failed) fetched.retry()
  }

  // Runs only when the form is sent. Nominatim forbids searching while typing.
  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const text = String(new FormData(event.currentTarget).get('place') ?? '').trim()
    if (!text || !services?.nominatim) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setFound({ status: 'loading' })
    searchPlaces(services.nominatim, text, controller.signal)
      .then((places) => !controller.signal.aborted && setFound({ status: 'done', places }))
      .catch(() => !controller.signal.aborted && setFound({ status: 'error' }))
  }
  useEffect(() => () => request.current?.abort(), [])

  // "Show it on the map" in the problem section loads Delhi to Lucknow with two passes.
  useEffect(() => {
    const load = () => {
      setMode('sample')
      setTrip({ from: cityPlace('delhi'), to: cityPlace('lucknow') })
      setPasses(2)
      setRate(7)
      setReplay(null)
      // The route is drawn again once the page has scrolled up to the planner.
      setTimeout(() => setReplay({ key: Date.now(), states: [] }), 500)
    }
    window.addEventListener('tollwise:demo', load)
    return () => window.removeEventListener('tollwise:demo', load)
  }, [])

  const startReplay = () => {
    if (!solution || !toId) return
    setReplay({ key: Date.now(), states: searchTrace(solution, toId, passes) })
  }

  const fromPin = useMemo(() => ({ coord: trip.from.coord, name: trip.from.name }), [trip.from])
  const toPin = useMemo(() => ({ coord: trip.to.coord, name: trip.to.name }), [trip.to])

  const base = solution?.routes[0]?.cost ?? 0
  const top = Math.max(1, ...(solution?.routes.map((r) => r?.cost ?? 0) ?? [1]))
  const progress = `${fetched.done} of ${fetched.total} searches done`

  return (
    <div className="planner" id="planner">
      <div className="lp-modes" role="radiogroup" aria-label="Which roads to use">
        {MODES.map(([value, text]) => (
          <label key={value}>
            <input
              type="radio"
              name="mode"
              checked={mode === value}
              disabled={value === 'live' && !liveAvailable}
              onChange={() => changeMode(value)}
            />
            <span>{text}</span>
          </label>
        ))}
      </div>

      <div className="ctl">
        {(['from', 'to'] as const).map((role, i) => (
          <div className="lp-field" key={role} style={{ order: i === 0 ? 0 : 2 }}>
            <label htmlFor={`lp-${role}`}>{role === 'from' ? 'From' : 'To'}</label>
            <select
              id={`lp-${role}`}
              value={trip[role].id}
              onChange={(e) => {
                const place = placeById(e.target.value)
                if (place) pick(role, place)
              }}
            >
              {extras.length > 0 && (
                <optgroup label="Searched places">
                  {extras.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Listed cities">
                {sortedCities.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
        ))}
        <button
          className="lp-swap"
          type="button"
          style={{ order: 1 }}
          onClick={swap}
          aria-label="Swap start and end"
        >
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <path
              d="M4 7h11M12 4l3 3-3 3M16 13H5M8 10l-3 3 3 3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <div className="passes" style={{ order: 3 }}>
          <div className="lp-field">
            <span className="lbl" id="lp-plbl">
              Free passes
            </span>
            <div className="seg" role="radiogroup" aria-labelledby="lp-plbl">
              {[0, 1, 2, 3, 4, 5].map((p) => (
                <label key={p}>
                  <input
                    type="radio"
                    name="passes"
                    value={p}
                    checked={passes === p}
                    onChange={() => {
                      setReplay(null)
                      setPasses(p)
                    }}
                  />
                  <span>{p}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="lp-field">
            <label htmlFor="lp-fuel">Fuel cost</label>
            <div className="lp-fuel">
              <input
                id="lp-fuel"
                type="range"
                min={3}
                max={15}
                step={1}
                value={rate}
                onChange={(e) => {
                  setReplay(null)
                  setRate(Number(e.target.value))
                }}
              />
              <output htmlFor="lp-fuel">₹{rate} per km</output>
            </div>
          </div>
        </div>
      </div>

      {live && services?.nominatim && (
        <div className="search">
          <form onSubmit={search}>
            <div className="lp-field">
              <label htmlFor="lp-place">Search any place in India</label>
              <input id="lp-place" name="place" type="search" autoComplete="off" placeholder="For example Udaipur" />
            </div>
            <button className="btn btn-alt" type="submit" disabled={found.status === 'loading'}>
              Search places
            </button>
          </form>
          {found.status === 'loading' && (
            <p className="note" role="status">
              <span>
                <i className="spin" aria-hidden="true" />
                Searching places
              </span>
            </p>
          )}
          {found.status === 'error' && (
            <p className="note" role="alert">
              <span>The place search could not be reached. Try again in a moment.</span>
            </p>
          )}
          {found.status === 'done' &&
            (found.places.length === 0 ? (
              <p className="note" role="status">
                <span>No places found. Try another spelling.</span>
              </p>
            ) : (
              <ul className="found">
                {found.places.map((p) => (
                  <li key={p.id}>
                    <div>
                      <strong>{p.name}</strong>
                      <small>{p.detail}</small>
                    </div>
                    <button type="button" onClick={() => choose('from', p)} aria-label={`Start at ${p.name}`}>
                      Start
                    </button>
                    <button type="button" onClick={() => choose('to', p)} aria-label={`End at ${p.name}`}>
                      End
                    </button>
                  </li>
                ))}
              </ul>
            ))}
        </div>
      )}

      <div className="pbody">
        <div className="mapbox">
          <SvgMap
            network={network}
            live={live}
            route={route}
            from={fromPin}
            to={toPin}
            replay={replay}
            onPick={(id) => {
              pick(next, cityPlace(id))
              setNext(next === 'from' ? 'to' : 'from')
            }}
          />
          {!live && (
            <span className="lp-hint">
              {next === 'from' ? 'Click a city to set the start' : 'Click a city to set the end'}
            </span>
          )}
          <button className="lp-replay" type="button" onClick={startReplay} disabled={!route || finding}>
            Replay the search
          </button>
          <div className="lp-legend" aria-hidden="true">
            <span><i style={{ borderColor: 'var(--route)' }} />Paid</span>
            <span><i style={{ borderColor: 'var(--pass)', borderTopStyle: 'dashed' }} />Pass used</span>
            <span><i style={{ borderColor: 'var(--toll)' }} />Toll road</span>
          </div>
        </div>

        <div className="result">
          {failed && (
            <p className="note" role="alert">
              <span>Live roads could not be loaded. Showing the sample map instead.</span>
              <button type="button" onClick={fetched.retry}>
                Try again
              </button>
            </p>
          )}
          {finding && (
            <p className="note" role="status">
              <span>
                <i className="spin" aria-hidden="true" />
                Checking roads, {fetched.total > 0 ? progress : 'asking OSRM'}. The price may still drop.
              </span>
            </p>
          )}
          {untolled && (
            <p className="note" role="status">
              <span>No toll charges on these roads, so a pass has nothing to cancel. Try a longer trip.</span>
            </p>
          )}
          {route && solution ? (
            <>
              <div className="lp-total" aria-live="polite">
                <small>Cheapest total</small>
                <strong>
                  <Count value={route.cost} />
                </strong>
                <dl className="stats">
                  <div><dt>Distance</dt><dd>{distance(route.km)}</dd></div>
                  <div><dt>Fuel</dt><dd>{rupees(route.fuel)}</dd></div>
                  <div><dt>Tolls paid</dt><dd>{rupees(route.tollPaid)}</dd></div>
                  <div><dt>Cancelled</dt><dd>{rupees(route.tollSaved)}</dd></div>
                </dl>
              </div>
              <div>
                <div className="ladder-h" id="lp-lh">Total by number of passes</div>
                <div className="lp-ladder" role="group" aria-labelledby="lp-lh">
                  {solution.routes.map((r, k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={k === passes}
                      aria-label={`${k} passes, ${r ? rupees(r.cost) : 'no route'}`}
                      onClick={() => {
                        setReplay(null)
                        setPasses(k)
                      }}
                    >
                      <b>{r ? compact(r.cost) : '-'}</b>
                      <span
                        className="bar"
                        style={{ height: `${Math.max(6, Math.round(((r?.cost ?? base) / top) * 84))}px` }}
                      />
                      <span>{k}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            !finding && (
              <p className="note" role="status">
                <span>
                  {trip.from.id === trip.to.id
                    ? 'Pick two different places.'
                    : !fromId || !toId
                      ? 'The sample map only covers the listed cities. Choose listed cities for both ends, or switch to live roads.'
                      : 'No road route found between these places. Choose another start or end.'}
                </span>
              </p>
            )
          )}
        </div>

        {route && (
          <details>
            <summary>Show the stops</summary>
            <ol className="stops">
              {rows.map((r) => (
                <li key={r.id}>
                  <span>{r.title}</span>
                  <span>{distance(r.km)}</span>
                  <span className={`lp-tag ${r.passes > 0 ? 'pass' : r.paid > 0 ? 'toll' : ''}`}>
                    {r.passes > 0 ? 'Pass used' : r.paid > 0 ? rupees(r.paid) : 'No toll'}
                  </span>
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>

      <p className="lp-fine">
        {live
          ? 'Roads, distances and driving times come from OpenStreetMap through OSRM. Toll prices are made up: about one charge every 55 km on roads marked as tolled. Only a few candidate roads are compared, so a cheaper way may exist.'
          : 'Roads, distances and toll prices on this map are sample data.'}{' '}
        Do not use this to plan a real journey.
      </p>
    </div>
  )
}
