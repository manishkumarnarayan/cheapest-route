import { useEffect, useState } from 'react'
import type { Network, Place } from '../types'
import { findRoads } from './candidates'
import { loadServices, type Services } from './config'

/** Null until public/services.json has been read. */
export function useServices() {
  const [services, setServices] = useState<Services | null>(null)
  useEffect(() => {
    let active = true
    loadServices().then((loaded) => active && setServices(loaded))
    return () => {
      active = false
    }
  }, [])
  return services
}

export interface LiveRoads {
  status: 'loading' | 'ready' | 'error'
  /** Present as soon as the first reply is in, and grows while loading */
  network: Network | null
  done: number
  total: number
}

const WAITING: LiveRoads = { status: 'loading', network: null, done: 0, total: 0 }

export function useLiveRoads(base: string | null, from: Place, to: Place, enabled: boolean) {
  const [attempt, setAttempt] = useState(0)
  const key = `${base}|${from.id}|${to.id}|${attempt}`
  const [result, setResult] = useState<{ key: string; roads: LiveRoads }>()

  useEffect(() => {
    if (!enabled || !base) return
    const controller = new AbortController()
    const report = (roads: LiveRoads) => {
      if (!controller.signal.aborted) setResult({ key, roads })
    }
    report(WAITING)
    findRoads(base, from, to, (p) => report({ status: 'loading', ...p }), controller.signal)
      .then((network) => report({ status: 'ready', network, done: 0, total: 0 }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        console.warn('Live routing failed.', error)
        report({ status: 'error', network: null, done: 0, total: 0 })
      })
    return () => controller.abort()
    // `key` covers the places, so a new object for the same place is not a new trip.
  }, [key, enabled])

  // Never hand out roads that belong to the previous trip.
  const roads = result?.key === key ? result.roads : WAITING
  return { ...roads, retry: () => setAttempt((n) => n + 1) }
}
