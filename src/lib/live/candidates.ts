/** Asks OSRM for a handful of different ways to make one trip. */
import { cities } from '../../data/network'
import { haversine } from '../geo'
import type { LngLat, Network, Place } from '../types'
import { buildNetwork } from './graph'
import { OsrmError, fetchRoutes, type OsrmRoute, type RouteRequest } from './osrm'

/**
 * OSRM alone returns the fastest route and perhaps one other. To give the solver
 * real choices, also ask for routes through a large town on each side of the
 * straight line between the two ends.
 */
export function pickVias(from: LngLat, to: LngLat): LngLat[] {
  const direct = haversine(from, to)
  if (direct < 40) return []

  const best: Partial<Record<'left' | 'right', { coord: LngLat; score: number }>> = {}
  for (const city of cities) {
    const first = haversine(from, city.coord)
    const second = haversine(city.coord, to)
    const detour = (first + second) / direct
    if (first < direct * 0.25 || second < direct * 0.25 || detour < 1.02 || detour > 1.3) continue

    const cross =
      (to[0] - from[0]) * (city.coord[1] - from[1]) -
      (to[1] - from[1]) * (city.coord[0] - from[0])
    const side = cross > 0 ? 'left' : 'right'
    // Aim for a modest detour, preferring large cities with several roads.
    const score = Math.abs(detour - 1.1) - (city.major ? 0.05 : 0)
    if (!best[side] || score < best[side].score) best[side] = { coord: city.coord, score }
  }
  return [best.left, best.right].flatMap((via) => (via ? [via.coord] : []))
}

export function planRequests(from: LngLat, to: LngLat, tollFree: boolean): RouteRequest[] {
  return [
    { points: [from, to], alternatives: 3 },
    ...(tollFree ? [{ points: [from, to], avoidTolls: true }] : []),
    ...pickVias(from, to).map((via) => ({ points: [from, via, to] })),
  ]
}

export interface Progress {
  network: Network
  done: number
  total: number
}

const UNSUPPORTED = ['InvalidValue', 'InvalidOptions', 'NotImplemented']
const cache = new Map<string, Network>()
// Some servers are not set up to avoid toll roads. Ask only until one says so.
const noExclude = new Set<string>()

/**
 * Resolves with the road graph for a trip, reporting a growing graph after each
 * reply. Rejects only if the first request fails.
 */
export async function findRoads(
  base: string,
  from: Place,
  to: Place,
  onProgress: (progress: Progress) => void,
  signal: AbortSignal,
): Promise<Network> {
  const key = [base, from.id, from.coord, to.id, to.coord].join('|')
  const cached = cache.get(key)
  if (cached) return cached

  if (haversine(from.coord, to.coord) < 0.05) {
    return buildNetwork([], from, to)
  }

  const requests = planRequests(from.coord, to.coord, !noExclude.has(base))
  const routes: OsrmRoute[] = []
  let failures = 0

  for (const [i, request] of requests.entries()) {
    try {
      routes.push(...(await fetchRoutes(base, request, signal)))
    } catch (error) {
      signal.throwIfAborted()
      if (i === 0) throw error
      if (request.avoidTolls && error instanceof OsrmError && UNSUPPORTED.includes(error.code)) {
        noExclude.add(base)
      } else failures++
      continue
    }
    if (i < requests.length - 1) {
      onProgress({ network: buildNetwork(routes, from, to), done: i + 1, total: requests.length })
    }
  }

  const network = buildNetwork(routes, from, to)
  // Keep only complete answers, so a trip with a failed request is tried again.
  if (failures === 0) cache.set(key, network)
  return network
}
