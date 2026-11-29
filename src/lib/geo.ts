import type { City, LngLat, Road } from './types'

export type { LngLat }

/** Great-circle distance in kilometres. */
export function haversine([x1, y1]: LngLat, [x2, y2]: LngLat) {
  const rad = Math.PI / 180
  const h =
    Math.sin(((y2 - y1) * rad) / 2) ** 2 +
    Math.cos(y1 * rad) * Math.cos(y2 * rad) * Math.sin(((x2 - x1) * rad) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

/**
 * Douglas-Peucker: drops shape points that move the line by less than
 * `tolerance` degrees (0.0003 is about 30 m). Both ends are always kept.
 */
export function simplify(points: LngLat[], tolerance = 0.0003): LngLat[] {
  if (points.length < 3) return points
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack: [number, number][] = [[0, points.length - 1]]
  while (stack.length) {
    const [from, to] = stack.pop()!
    const [x, y] = points[from]
    const dx = points[to][0] - x
    const dy = points[to][1] - y
    const length = dx * dx + dy * dy
    let far = -1
    let worst = tolerance * tolerance
    for (let i = from + 1; i < to; i++) {
      const px = points[i][0] - x
      const py = points[i][1] - y
      const t = length ? Math.max(0, Math.min(1, (px * dx + py * dy) / length)) : 0
      const off = (px - t * dx) ** 2 + (py - t * dy) ** 2
      if (off > worst) {
        worst = off
        far = i
      }
    }
    if (far > 0) {
      keep[far] = 1
      stack.push([from, far], [far, to])
    }
  }
  return points.filter((_, i) => keep[i])
}

/** A stable value in [0, 1) derived from a string. */
export function hash(text: string) {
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
