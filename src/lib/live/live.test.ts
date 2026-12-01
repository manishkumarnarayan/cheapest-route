import { afterEach, describe, expect, it, vi } from 'vitest'
import { solve } from '../dijkstra'
import { haversine } from '../geo'
import { liveRows } from '../stretches'
import type { LngLat, Place } from '../types'
import { findRoads, pickVias, planRequests } from './candidates'
import { END, START, buildNetwork, tracePieces } from './graph'
import { searchPlaces, toPlace } from './nominatim'
import { routeUrl, type OsrmRoute } from './osrm'
import { createThrottle } from './throttle'

const place = (id: string, coord: LngLat): Place => ({ id, name: id, detail: '', coord })

/** Evenly spaced points from a to b. */
const line = (a: LngLat, b: LngLat, steps = 40): LngLat[] =>
  Array.from({ length: steps + 1 }, (_, i) => [
    a[0] + ((b[0] - a[0]) * i) / steps,
    a[1] + ((b[1] - a[1]) * i) / steps,
  ])

/** A fake OSRM route with one step for each stretch, driven at 60 km/h. */
function route(...stretches: { points: LngLat[]; ref: string; toll?: boolean }[]): OsrmRoute {
  const steps = stretches.map(({ points, ref, toll }) => {
    const km = points.slice(1).reduce((sum, p, i) => sum + haversine(points[i], p), 0)
    return {
      distance: km * 1000,
      duration: km * 60,
      name: '',
      ref,
      geometry: { coordinates: points },
      intersections: [{ location: points[0], classes: toll ? ['toll'] : [] }],
    }
  })
  return { legs: [{ steps }] }
}

// A direct tolled road from west to east, and a longer free one that shares both ends.
const west: LngLat = [75, 25]
const fork: LngLat = [75.2, 25]
const join: LngLat = [77.8, 25]
const east: LngLat = [78, 25]
const start = { points: line(west, fork), ref: 'SH 1' }
const finish = { points: line(join, east), ref: 'SH 1' }
const tolled = route(start, { points: line(fork, join, 260), ref: 'SH 5', toll: true }, finish)
const free = route(
  start,
  { points: line(fork, [76.5, 25.7]), ref: 'SH 9' },
  { points: line([76.5, 25.7], join), ref: 'SH 9' },
  finish,
)
const from = place('west', west)
const to = place('east', east)

describe('live road graph', () => {
  const network = buildNetwork([tolled, free], from, to)

  it('charges tolls only on tolled road, once per grid line', () => {
    const fees = tracePieces(tolled).filter((p) => p.fee > 0)
    expect(fees.length).toBeGreaterThanOrEqual(4)
    expect(fees.every((p) => p.tolled && p.fee >= 80 && p.fee <= 160)).toBe(true)
    expect(tracePieces(free).every((p) => p.fee === 0)).toBe(true)
  })

  it('charges national highways and expressways even without a toll tag', () => {
    const charges = (ref: string) =>
      tracePieces(route({ points: line(fork, join, 260), ref })).filter((p) => p.fee > 0).length
    for (const ref of ['NH 48', 'NH48', 'NH-48', 'NE 4', 'SH 17; NH 48']) {
      expect(charges(ref), ref).toBeGreaterThanOrEqual(4)
    }
    for (const ref of ['', 'SH 9', 'MDR 12', 'AH 47']) expect(charges(ref), ref).toBe(0)
  })

  it('charges motorways, which OSRM marks with their own class', () => {
    const motorway = route({ points: line(fork, join, 260), ref: '' })
    motorway.legs[0].steps[0].intersections![0].classes = ['motorway']
    expect(tracePieces(motorway).some((p) => p.fee > 0)).toBe(true)
  })

  it('gives the same road the same charges whichever route reports it', () => {
    const total = (r: OsrmRoute) => tracePieces(r).reduce((sum, p) => sum + p.fee, 0)
    expect(total(route({ points: line(fork, join, 260), ref: 'X', toll: true }))).toBe(total(tolled))
  })

  it('puts at most one charge on each road, so a pass cancels one charge', () => {
    const roadTolls = network.roads.reduce((sum, r) => sum + r.toll, 0)
    const pieceTolls = tracePieces(tolled).reduce((sum, p) => sum + p.fee, 0)
    expect(roadTolls).toBe(pieceTolls)
    expect(network.roads.filter((r) => r.toll > 0).length).toBe(
      tracePieces(tolled).filter((p) => p.fee > 0).length,
    )
    expect(network.roads.every((r) => r.oneway && r.km > 0)).toBe(true)
  })

  it('shares the stretches both routes use', () => {
    const km = network.roads.reduce((sum, r) => sum + r.km, 0)
    const separate = [tolled, free]
      .flatMap((r) => r.legs[0].steps)
      .reduce((sum, s) => sum + s.distance / 1000, 0)
    const shared = [start, finish].reduce(
      (sum, s) => sum + haversine(s.points[0], s.points.at(-1)!),
      0,
    )
    expect(km).toBeCloseTo(separate - shared, 0)
  })

  it('lets Dijkstra move from the free road to the toll road as passes grow', () => {
    // Fuel only: the shorter tolled road costs more once tolls are added.
    const { routes } = solve(network, START, END, 1)
    const refs = (k: number) => liveRows(routes[k]!.legs).map((r) => r.title)
    expect(refs(0)).toContain('SH 9')
    expect(routes[0]!.tollPaid).toBe(0)
    for (let k = 1; k < routes.length; k++) {
      expect(routes[k]!.cost).toBeLessThanOrEqual(routes[k - 1]!.cost)
      expect(routes[k]!.passesUsed).toBeLessThanOrEqual(k)
    }
  })

  it('lists the route by road name with totals that match', () => {
    const best = solve(network, START, END, 20).routes[2]!
    const rows = liveRows(best.legs)
    const sum = (key: 'km' | 'hours' | 'paid' | 'saved' | 'passes') =>
      rows.reduce((total, row) => total + row[key], 0)
    expect(sum('km')).toBeCloseTo(best.km, 6)
    expect(sum('hours')).toBeCloseTo(best.hours, 6)
    expect(sum('paid')).toBe(best.tollPaid)
    expect(sum('saved')).toBe(best.tollSaved)
    expect(sum('passes')).toBe(best.passesUsed)
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length)
  })

  it('is just the two ends when there are no routes', () => {
    const empty = buildNetwork([], from, to)
    expect(empty.cities.map((c) => c.id)).toEqual([START, END])
    expect(empty.roads).toEqual([])
    expect(solve(empty, START, END, 7).routes[0]).toBeNull()
  })
})

describe('requests to OSRM', () => {
  const delhi: LngLat = [77.209, 28.614]
  const mumbai: LngLat = [72.877, 19.076]

  it('asks for a town on each side of a long trip, and none for a short one', () => {
    const vias = pickVias(delhi, mumbai)
    expect(vias).toHaveLength(2)
    const side = ([x, y]: LngLat) =>
      Math.sign(
        (mumbai[0] - delhi[0]) * (y - delhi[1]) - (mumbai[1] - delhi[1]) * (x - delhi[0]),
      )
    expect(side(vias[0])).not.toBe(side(vias[1]))
    expect(pickVias(delhi, [77.4, 28.6])).toEqual([])
  })

  it('stays within four requests a trip', () => {
    expect(planRequests(delhi, mumbai, true)).toHaveLength(4)
    expect(planRequests(delhi, mumbai, false).some((r) => r.avoidTolls)).toBe(false)
  })

  it('builds the route address', () => {
    const url = routeUrl('https://osrm.test', { points: [delhi, mumbai], avoidTolls: true })
    expect(url).toContain('/route/v1/driving/77.209000,28.614000;72.877000,19.076000?')
    expect(url).toContain('exclude=toll')
    expect(url).toContain('steps=true')
  })
})

describe('throttle', () => {
  afterEach(() => vi.useRealTimers())

  it('starts requests at least a gap apart, even after a failure', async () => {
    vi.useFakeTimers()
    const throttle = createThrottle(1100)
    const starts: number[] = []
    const task = async () => void starts.push(Date.now())
    const failing = throttle(async () => {
      await task()
      throw new Error('no')
    })
    const rest = [throttle(task), throttle(task)]
    const failed = expect(failing).rejects.toThrow('no')
    await vi.advanceTimersByTimeAsync(5000)
    await failed
    await Promise.all(rest)
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(1100)
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(1100)
  })

  it('never runs a request that was cancelled while waiting', async () => {
    vi.useFakeTimers()
    const throttle = createThrottle(1100)
    const controller = new AbortController()
    const task = vi.fn(async () => {})
    await throttle(task)
    const waiting = expect(throttle(task, controller.signal)).rejects.toThrow()
    controller.abort()
    await waiting
    expect(task).toHaveBeenCalledTimes(1)
  })
})

describe('network use', () => {
  afterEach(() => vi.unstubAllGlobals())

  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status })

  it('asks Nominatim once for the same words', async () => {
    const result = {
      osm_type: 'node',
      osm_id: 7,
      lat: '30.45',
      lon: '78.07',
      display_name: 'Mussoorie, Dehradun, Uttarakhand, 248179, India',
      address: { state_district: 'Dehradun', state: 'Uttarakhand' },
    }
    const fetch = vi.fn(async (_url: string) => reply([result]))
    vi.stubGlobal('fetch', fetch)

    const first = await searchPlaces('https://names.test', '  Mussoorie ')
    const second = await searchPlaces('https://names.test', 'mussoorie')

    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][0]).toContain('countrycodes=in')
    expect(second).toEqual(first)
    expect(first[0]).toEqual({
      id: 'osm:node:7',
      name: 'Mussoorie',
      detail: 'Dehradun, Uttarakhand',
      coord: [78.07, 30.45],
    })
    expect(toPlace({ ...result, address: undefined }).detail).toBe('Uttarakhand, 248179')
  })

  it('carries on when the server cannot avoid tolls, and stops asking it to', async () => {
    const fetch = vi.fn(async (url: string) =>
      url.includes('exclude=toll')
        ? reply({ code: 'InvalidValue', message: 'Exclude flag combination is not supported.' }, 400)
        : reply({ code: 'Ok', routes: [tolled] }),
    )
    vi.stubGlobal('fetch', fetch)
    const signal = new AbortController().signal

    const network = await findRoads('https://a.test', from, to, () => {}, signal)
    expect(network.roads.length).toBeGreaterThan(0)
    const asked = () => fetch.mock.calls.filter(([url]) => url.includes('exclude=toll')).length
    expect(asked()).toBe(1)
    await findRoads('https://a.test', from, place('far', [77.5, 25]), () => {}, signal)
    expect(asked()).toBe(1)
  }, 20_000)

  it('fails when the first request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply({ code: 'NoRoute' }, 400)))
    const signal = new AbortController().signal
    await expect(findRoads('https://b.test', from, to, () => {}, signal)).rejects.toMatchObject({
      code: 'NoRoute',
    })
  }, 20_000)
})
