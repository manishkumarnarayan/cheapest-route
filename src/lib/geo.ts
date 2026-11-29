import type { City, Road } from './types'

export type LngLat = [number, number]

/** A stable value in [0, 1) derived from a string. */
function hash(text: string) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return (h >>> 0) / 4294967296
}

/**
 * Schematic road shape: a gentle curve between two cities. These are not real
 * road geometries, and the curve has no effect on distance or cost.
 */
export function roadPath(road: Road, cities: Map<string, City>, steps = 32): LngLat[] {
  const [x1, y1] = cities.get(road.from)!.coord
  const [x2, y2] = cities.get(road.to)!.coord
  const h = hash(road.id)
  // Kept small so long roads do not appear to cross coasts or borders.
  const bend = road.bend ?? (h < 0.5 ? -1 : 1) * (0.02 + (h % 0.5) * 0.06)
  const cx = (x1 + x2) / 2 - (y2 - y1) * bend
  const cy = (y1 + y2) / 2 + (x2 - x1) * bend

  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps
    const u = 1 - t
    return [u * u * x1 + 2 * u * t * cx + t * t * x2, u * u * y1 + 2 * u * t * cy + t * t * y2]
  })
}
