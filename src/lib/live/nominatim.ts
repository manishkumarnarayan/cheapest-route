/**
 * Place search with Nominatim. The public server's usage policy applies:
 * https://operations.osmfoundation.org/policies/nominatim/
 * In short: search only when the user asks (never while typing), at most one
 * request per second, cache results, and credit OpenStreetMap.
 */
import type { Place } from '../types'
import { createThrottle, withTimeout } from './throttle'

interface Result {
  osm_type: string
  osm_id: number
  lat: string
  lon: string
  name?: string
  display_name: string
  address?: Partial<Record<'state_district' | 'county' | 'state', string>>
}

const CACHE_KEY = 'tollwise.places'
const CACHE_SIZE = 60

const throttle = createThrottle(1100)
const memory = new Map<string, Place[]>()

function stored(): [string, Place[]][] {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '[]') as [string, Place[]][]
  } catch {
    return []
  }
}

function remember(key: string, places: Place[]) {
  memory.set(key, places)
  try {
    const others = stored().filter(([k]) => k !== key)
    const entries = [[key, places], ...others].slice(0, CACHE_SIZE)
    localStorage.setItem(CACHE_KEY, JSON.stringify(entries))
  } catch {
    // Storage can be full or blocked. The memory cache still works.
  }
}

function recall(key: string) {
  const hit = memory.get(key) ?? stored().find(([k]) => k === key)?.[1]
  if (hit) memory.set(key, hit)
  return hit
}

export function toPlace(result: Result): Place {
  const [first, ...rest] = result.display_name.split(',').map((part) => part.trim())
  const name = result.name || first
  const { state_district, county, state } = result.address ?? {}
  const area = [state_district ?? county, state].filter((part) => part && part !== name)
  return {
    id: `osm:${result.osm_type}:${result.osm_id}`,
    name,
    detail: [...new Set(area)].join(', ') || rest.slice(-3, -1).join(', '),
    coord: [Number(result.lon), Number(result.lat)],
  }
}

/** Places in India matching the query. */
export async function searchPlaces(base: string, query: string, signal?: AbortSignal) {
  const text = query.trim().replace(/\s+/g, ' ')
  const key = `${base}|${text.toLowerCase()}`
  const cached = recall(key)
  if (cached) return cached

  const params = new URLSearchParams({
    q: text,
    format: 'jsonv2',
    addressdetails: '1',
    countrycodes: 'in',
    'accept-language': 'en',
    limit: '6',
  })
  const results = await throttle(async () => {
    // The browser sends this site's address as the Referer, which identifies the app.
    const response = await fetch(`${base}/search?${params}`, {
      signal: withTimeout(10_000, signal),
    })
    if (!response.ok) throw new Error(`Search failed: ${response.status}`)
    return (await response.json()) as Result[]
  }, signal)

  const places = results.map(toPlace)
  remember(key, places)
  return places
}
