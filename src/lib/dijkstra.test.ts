import { describe, expect, it } from 'vitest'
import { cities, roads } from '../data/network'
import { MAX_PASSES, fuelCost, searchTrace, solve } from './dijkstra'
import type { Network, Road } from './types'

/** Slow but obviously correct: try every simple path, waive its k largest tolls. */
function bruteForce(network: Network, from: string, to: string, rate: number, k: number) {
  let best: { cost: number; km: number } | null = null
  const seen = new Set([from])
  const path: Road[] = []

  const walk = (city: string) => {
    if (city === to) {
      const tolls = path.map((r) => r.toll).sort((a, b) => b - a)
      const cost =
        path.reduce((s, r) => s + fuelCost(r, rate) + r.toll, 0) -
        tolls.slice(0, k).reduce((s, t) => s + t, 0)
      const km = path.reduce((s, r) => s + r.km, 0)
      if (!best || cost < best.cost || (cost === best.cost && km < best.km)) best = { cost, km }
      return
    }
    for (const road of network.roads) {
      const back = road.to === city && !road.oneway
      const next = road.from === city ? road.to : back ? road.from : null
      if (next === null || seen.has(next)) continue
      seen.add(next)
      path.push(road)
      walk(next)
      path.pop()
      seen.delete(next)
    }
  }

  walk(from)
  return best as { cost: number; km: number } | null
}

/** Small seeded generator so a failing case can be reproduced. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function randomNetwork(seed: number): Network {
  const next = random(seed)
  const int = (n: number) => Math.floor(next() * n)
  const size = 2 + int(6)
  const cs = Array.from({ length: size }, (_, i) => ({
    id: `c${i}`,
    name: `C${i}`,
    state: 'Test',
    coord: [0, 0] as [number, number],
  }))
  const rs: Road[] = []
  for (let i = 0, n = int(13); i < n; i++) {
    const a = int(size)
    const b = (a + 1 + int(size - 1)) % size
    rs.push({
      id: `r${i}`,
      from: `c${a}`,
      to: `c${b}`,
      kind: 'highway',
      km: 1 + int(50),
      toll: next() < 0.35 ? 0 : 5 * (1 + int(60)),
      // Live roads are one-way, so the solver has to respect direction.
      oneway: next() < 0.25,
    })
  }
  return { cities: cs, roads: rs }
}

describe('solve', () => {
  it('matches brute force on 2000 random networks for every pass count', () => {
    for (let seed = 1; seed <= 2000; seed++) {
      const network = randomNetwork(seed)
      const to = network.cities.at(-1)!.id
      const rate = [0, 1, 7.5][seed % 3]
      const { routes } = solve(network, 'c0', to, rate)

      for (let k = 0; k <= MAX_PASSES; k++) {
        const expected = bruteForce(network, 'c0', to, rate, k)
        const route = routes[k]
        const actual = route && { cost: route.cost, km: route.km }
        expect(actual, `seed ${seed}, passes ${k}`).toEqual(expected)
      }
    }
  })

  const network = { cities, roads }

  it('returns connected legs whose totals add up, across the demo map', () => {
    // Every 15th city as a start, paired with every destination.
    for (const a of cities.filter((_, i) => i % 15 === 0)) {
      for (const b of cities) {
        const { routes } = solve(network, a.id, b.id, 7)
        routes.forEach((route, k) => {
          expect(route).not.toBeNull()
          const r = route!
          expect(r.passesUsed).toBeLessThanOrEqual(k)
          expect(r.legs.filter((l) => l.passUsed)).toHaveLength(r.passesUsed)
          expect(r.fuel + r.tollPaid).toBe(r.cost)
          let at = a.id
          for (const leg of r.legs) {
            expect(leg.from).toBe(at)
            at = leg.to
          }
          expect(at).toBe(b.id)
          if (k > 0) expect(r.cost).toBeLessThanOrEqual(routes[k - 1]!.cost)
        })
      }
    }
  })

  it('costs nothing when start and end are the same city', () => {
    const route = solve(network, 'agra', 'agra', 7).routes[3]!
    expect(route.cost).toBe(0)
    expect(route.legs).toEqual([])
  })

  it('returns null when the cities are not connected', () => {
    const island = { cities, roads: [] }
    expect(solve(island, 'delhi', 'agra', 7).routes.every((r) => r === null)).toBe(true)
  })

  it('ends the search trace at the destination', () => {
    const solution = solve(network, 'delhi', 'varanasi', 7)
    const trace = searchTrace(solution, 'varanasi', 2)
    expect(trace.at(-1)!.city).toBe('varanasi')
    expect(trace.every((s) => s.passesUsed <= 2)).toBe(true)
  })

  it('rejects negative tolls, which Dijkstra cannot handle', () => {
    const bad = { cities, roads: [{ ...roads[0], toll: -1 }] }
    expect(() => solve(bad, 'delhi', 'meerut', 7)).toThrow()
  })
})
