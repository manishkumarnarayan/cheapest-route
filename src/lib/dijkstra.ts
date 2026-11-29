/**
 * Cheapest route with free toll passes.
 *
 * Plain Dijkstra stores one best cost per city. That is not enough here: reaching
 * a city for ₹900 with both passes left can beat reaching it for ₹700 with none.
 * So the search runs on (city, passes used) states. Every toll road offers two
 * moves: pay the toll and stay on the same layer, or spend a pass and move up
 * one layer. All move costs are >= 0, so Dijkstra stays correct.
 *
 * Time:  O((K+1)(V + E) log((K+1)V))   for K passes, V cities, E roads
 * Space: O((K+1)(V + E))
 */
import { MinHeap } from './heap'
import type { Leg, Network, Road, RoadKind, Route, Settled } from './types'

export const MAX_PASSES = 5

/** Assumed average speeds in km/h, used only to estimate driving time. */
export const SPEED: Record<RoadKind, number> = { expressway: 95, highway: 65, free: 45 }

export interface Solution {
  /** routes[k] is the cheapest route using at most k passes, or null if unreachable */
  routes: (Route | null)[]
  /** Every state in the order it was finalised, for the search replay */
  settled: Settled[]
}

interface QueueEntry {
  state: number
  cost: number
  km: number
  used: number
}

interface Step {
  prevState: number
  road: Road
  passUsed: boolean
}

/** Cheaper wins. On a tie, shorter wins, then fewer passes. */
const order = (a: QueueEntry, b: QueueEntry) => a.cost - b.cost || a.km - b.km || a.used - b.used

/** Rounded to paise, so a road split into short pieces costs the same as a whole one. */
export const fuelCost = (road: Road, ratePerKm: number) =>
  Math.round(road.km * ratePerKm * 100) / 100

export const driveHours = (road: Road) => road.hours ?? road.km / SPEED[road.kind]

export function solve(
  network: Network,
  from: string,
  to: string,
  ratePerKm: number,
  maxPasses = MAX_PASSES,
): Solution {
  const ids = network.cities.map((c) => c.id)
  const index = new Map(ids.map((id, i) => [id, i]))
  const source = index.get(from)
  const target = index.get(to)
  if (source === undefined || target === undefined) throw new Error('Unknown city')
  if (ratePerKm < 0 || network.roads.some((r) => r.toll < 0 || r.km <= 0)) {
    throw new Error('Costs must be non-negative and distances positive')
  }

  const adjacent: { next: number; road: Road }[][] = ids.map(() => [])
  for (const road of network.roads) {
    const a = index.get(road.from)!
    const b = index.get(road.to)!
    adjacent[a].push({ next: b, road })
    if (!road.oneway) adjacent[b].push({ next: a, road })
  }

  const layers = maxPasses + 1
  const stateOf = (city: number, used: number) => city * layers + used
  const best: (QueueEntry | undefined)[] = new Array(ids.length * layers)
  const came: (Step | undefined)[] = new Array(ids.length * layers)
  const done = new Uint8Array(ids.length * layers)
  const settled: Settled[] = []
  const queue = new MinHeap<QueueEntry>(order)

  const start = { state: stateOf(source, 0), cost: 0, km: 0, used: 0 }
  best[start.state] = start
  queue.push(start)

  while (queue.size > 0) {
    const current = queue.pop()!
    // Lazy deletion: a state can sit in the queue more than once.
    if (done[current.state]) continue
    done[current.state] = 1

    const city = Math.floor(current.state / layers)
    settled.push({ city: ids[city], passesUsed: current.used })

    for (const { next, road } of adjacent[city]) {
      const fuel = fuelCost(road, ratePerKm)
      const relax = (used: number, cost: number, passUsed: boolean) => {
        const state = stateOf(next, used)
        const candidate = { state, cost, km: current.km + road.km, used }
        const known = best[state]
        if (done[state] || (known && order(candidate, known) >= 0)) return
        best[state] = candidate
        came[state] = { prevState: current.state, road, passUsed }
        queue.push(candidate)
      }

      relax(current.used, current.cost + fuel + road.toll, false)
      if (road.toll > 0 && current.used < maxPasses) {
        relax(current.used + 1, current.cost + fuel, true)
      }
    }
  }

  const rebuild = (end: QueueEntry): Route => {
    const legs: Leg[] = []
    let state = end.state
    while (came[state]) {
      const { prevState, road, passUsed } = came[state]!
      legs.unshift({
        road,
        from: ids[Math.floor(prevState / layers)],
        to: ids[Math.floor(state / layers)],
        fuel: fuelCost(road, ratePerKm),
        passUsed,
      })
      state = prevState
    }
    const sum = (f: (leg: Leg) => number) => legs.reduce((total, leg) => total + f(leg), 0)
    return {
      legs,
      cost: end.cost,
      fuel: sum((l) => l.fuel),
      tollPaid: sum((l) => (l.passUsed ? 0 : l.road.toll)),
      tollSaved: sum((l) => (l.passUsed ? l.road.toll : 0)),
      passesUsed: end.used,
      km: end.km,
      hours: sum((l) => driveHours(l.road)),
    }
  }

  // One search answers every pass count: "at most k" is the best of layers 0..k.
  const routes: (Route | null)[] = []
  let bestSoFar: QueueEntry | undefined
  for (let used = 0; used < layers; used++) {
    const entry = best[stateOf(target, used)]
    if (entry && (!bestSoFar || order(entry, bestSoFar) < 0)) bestSoFar = entry
    routes.push(bestSoFar ? rebuild(bestSoFar) : null)
  }

  return { routes, settled }
}

/** The states a search limited to `passes` passes finalises before it can stop. */
export function searchTrace(solution: Solution, to: string, passes: number): Settled[] {
  const trace: Settled[] = []
  for (const state of solution.settled) {
    if (state.passesUsed > passes) continue
    trace.push(state)
    if (state.city === to) break
  }
  return trace
}
