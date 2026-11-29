/** The parts of the OSRM route service this app uses. https://project-osrm.org/docs */
import type { LngLat } from '../types'
import { createThrottle, withTimeout } from './throttle'

export interface OsrmStep {
  /** metres */
  distance: number
  /** seconds */
  duration: number
  name?: string
  ref?: string
  geometry: { coordinates: LngLat[] }
  /** `classes` describes the road leaving that point, for example "toll" */
  intersections?: { location: LngLat; classes?: string[] }[]
}

export interface OsrmRoute {
  legs: { steps: OsrmStep[] }[]
}

export interface RouteRequest {
  points: LngLat[]
  /** How many other routes to ask for. Only valid with two points. */
  alternatives?: number
  avoidTolls?: boolean
}

export class OsrmError extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'OsrmError'
    this.code = code
  }
}

export function routeUrl(base: string, request: RouteRequest) {
  const coords = request.points.map(([x, y]) => `${x.toFixed(6)},${y.toFixed(6)}`).join(';')
  const params = new URLSearchParams({ overview: 'false', steps: 'true', geometries: 'geojson' })
  if (request.alternatives) params.set('alternatives', String(request.alternatives))
  if (request.avoidTolls) params.set('exclude', 'toll')
  return `${base}/route/v1/driving/${coords}?${params}`
}

// The public demo server asks for no more than one request per second.
const throttle = createThrottle(1100)

export function fetchRoutes(base: string, request: RouteRequest, signal?: AbortSignal) {
  return throttle(async () => {
    const response = await fetch(routeUrl(base, request), {
      signal: withTimeout(20_000, signal),
    })
    // OSRM explains errors in the body, even with a 400 status.
    const body = (await response.json().catch(() => null)) as {
      code?: string
      message?: string
      routes?: OsrmRoute[]
    } | null
    if (!response.ok || body?.code !== 'Ok' || !body.routes?.length) {
      throw new OsrmError(
        body?.code ?? `HTTP ${response.status}`,
        body?.message ?? 'The routing server did not return a route.',
      )
    }
    return body.routes
  }, signal)
}
