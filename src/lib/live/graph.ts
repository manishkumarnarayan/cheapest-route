/**
 * Turns several OSRM routes into one small road graph for the free-pass Dijkstra.
 * Where routes share a stretch of road they share edges, so the solver can mix
 * the start of one route with the end of another.
 */
import { hash, haversine, simplify } from '../geo'
import type { City, LngLat, Network, Place, Road, RoadPart } from '../types'
import type { OsrmRoute } from './osrm'

export const START = 'A'
export const END = 'B'

/** One straight piece of road between two neighbouring shape points. */
interface Piece {
  a: string
  b: string
  from: LngLat
  to: LngLat
  km: number
  hours: number
  tolled: boolean
  /** Made-up toll charged on this piece, usually 0 */
  fee: number
  ref: string
  name: string
}

/** Equal keys mean the same point on the road, to within about a metre. */
const keyOf = ([x, y]: LngLat) => `${x.toFixed(5)},${y.toFixed(5)}`

// OSRM reports `toll` only where OpenStreetMap tags it, and live trips can come
// back with no tag at all. Prices are made up anyway, so national highways and
// expressways are assumed to charge too.
const NATIONAL = /(^|;)\s*N[HE][\s-]*\d/i
const TOLL_CLASSES = ['toll', 'motorway']

/** For each shape point of a step, whether OSRM marks the road leaving it as tolled. */
function tollFlags(
  coords: LngLat[],
  keys: string[],
  intersections: { location: LngLat; classes?: string[] }[],
) {
  const flags: boolean[] = new Array(coords.length).fill(false)
  let at = 0
  for (const { location, classes } of intersections) {
    let index = keys.indexOf(keyOf(location), at)
    if (index < 0) {
      // Rounding can differ slightly, so fall back to the closest later point.
      index = at
      for (let i = at + 1; i < coords.length; i++) {
        if (haversine(coords[i], location) < haversine(coords[index], location)) index = i
      }
    }
    flags.fill(classes?.some((c) => TOLL_CLASSES.includes(c)) ?? false, index)
    at = index
  }
  return flags
}

// Toll charges are invented. One is placed wherever a tolled road crosses a line
// of a half-degree grid, roughly every 35 to 55 km, so the same road gets the
// same charge whichever route it came from.
const cellOf = ([x, y]: LngLat) =>
  `${Math.floor((x + 0.137) / 0.5)}:${Math.floor((y + 0.291) / 0.5)}`

/** ₹80 to ₹160, fixed for a given grid line. */
const feeFor = (line: string) => 80 + 5 * Math.floor(hash(line) * 17)

export function tracePieces(route: OsrmRoute): Piece[] {
  const pieces: Piece[] = []
  const charged = new Set<string>()

  for (const step of route.legs.flatMap((leg) => leg.steps)) {
    const coords = step.geometry.coordinates
    const lengths = coords.slice(1).map((c, i) => haversine(coords[i], c))
    const total = lengths.reduce((a, b) => a + b, 0)
    if (total === 0) continue
    const keys = coords.map(keyOf)
    const flags = tollFlags(coords, keys, step.intersections ?? [])
    const national = NATIONAL.test(step.ref ?? '')

    lengths.forEach((length, i) => {
      const from = coords[i]
      const to = coords[i + 1]
      if (keys[i] === keys[i + 1]) return
      // OSRM's step totals are more accurate than adding up straight pieces.
      const share = length / total
      const tolled = national || flags[i]
      let fee = 0
      if (tolled && cellOf(from) !== cellOf(to)) {
        const line = [cellOf(from), cellOf(to)].sort().join('|')
        // A winding road can cross the same line twice; charge only once.
        if (!charged.has(line)) fee = feeFor(line)
        charged.add(line)
      }
      pieces.push({
        a: keys[i],
        b: keys[i + 1],
        from,
        to,
        km: (step.distance / 1000) * share,
        hours: (step.duration / 3600) * share,
        tolled,
        fee,
        ref: step.ref?.split(';')[0].trim() ?? '',
        name: step.name ?? '',
      })
    })
  }
  return pieces
}

/** Joins the names along a chain of pieces. */
function partsOf(chain: Piece[]) {
  const parts: RoadPart[] = []
  for (const { ref, name, km, hours } of chain) {
    const last = parts.at(-1)
    if (last && last.ref === ref && last.name === name) {
      last.km += km
      last.hours += hours
    } else parts.push({ ref, name, km, hours })
  }
  return parts
}

// The network is rebuilt after every reply, so each route is only traced once.
const traces = new WeakMap<OsrmRoute, Piece[]>()

function traceOnce(route: OsrmRoute) {
  let pieces = traces.get(route)
  if (!pieces) traces.set(route, (pieces = tracePieces(route)))
  return pieces
}

export function buildNetwork(routes: OsrmRoute[], from: Place, to: Place): Network {
  const traced = routes.map(traceOnce).filter((pieces) => pieces.length > 0)

  // Separate requests can snap the trip ends to slightly different points.
  const alias = new Map<string, string>()
  for (const pieces of traced) {
    alias.set(pieces[0].a, START)
    alias.set(pieces.at(-1)!.b, END)
  }

  // Merge the routes. A piece is directed: it is only known to be drivable one way.
  const merged = new Map<string, Piece>()
  for (const piece of traced.flat()) {
    const a = alias.get(piece.a) ?? piece.a
    const b = alias.get(piece.b) ?? piece.b
    if (a === b) continue
    const key = `${a}>${b}`
    const known = merged.get(key)
    if (known) {
      known.tolled ||= piece.tolled
      known.fee = Math.max(known.fee, piece.fee)
    } else merged.set(key, { ...piece, a, b })
  }

  const leaving = new Map<string, Piece[]>()
  const arriving = new Map<string, Piece[]>()
  for (const piece of merged.values()) {
    leaving.set(piece.a, [...(leaving.get(piece.a) ?? []), piece])
    arriving.set(piece.b, [...(arriving.get(piece.b) ?? []), piece])
  }

  // Everything between two junctions becomes a single road. A toll charge always
  // starts a new road, so that one pass cancels exactly one charge.
  const isJunction = (key: string) => {
    if (key === START || key === END) return true
    const ins = arriving.get(key) ?? []
    const outs = leaving.get(key) ?? []
    if (ins.length !== 1 || outs.length !== 1) return true
    return outs[0].fee > 0 || ins[0].tolled !== outs[0].tolled
  }

  const cities: City[] = [
    { id: START, name: from.name, state: from.detail, coord: from.coord, major: true },
    { id: END, name: to.name, state: to.detail, coord: to.coord, major: true },
  ]
  const ids = new Map([
    [START, START],
    [END, END],
  ])
  const idFor = (key: string, coord: LngLat) => {
    let id = ids.get(key)
    if (!id) {
      id = `j${cities.length - 1}`
      ids.set(key, id)
      cities.push({ id, name: '', state: '', coord, junction: true })
    }
    return id
  }

  const roads: Road[] = []
  for (const [key, outs] of leaving) {
    if (!isJunction(key)) continue
    for (const first of outs) {
      const chain = [first]
      let last = first
      while (!isJunction(last.b)) {
        last = leaving.get(last.b)![0]
        chain.push(last)
      }
      const fromId = idFor(first.a, first.from)
      const toId = idFor(last.b, last.to)
      if (fromId === toId) continue
      roads.push({
        id: `r${roads.length}`,
        from: fromId,
        to: toId,
        kind: first.tolled ? 'highway' : 'free',
        km: chain.reduce((sum, p) => sum + p.km, 0) || 0.001,
        hours: chain.reduce((sum, p) => sum + p.hours, 0),
        toll: first.fee,
        oneway: true,
        path: simplify([first.from, ...chain.map((p) => p.to)]),
        parts: partsOf(chain),
      })
    }
  }

  return { cities, roads }
}
