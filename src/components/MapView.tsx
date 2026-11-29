import {
  AttributionControl,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  Popup,
  type GeoJSONSource,
  type PositionAnchor,
} from 'maplibre-gl'
import type { Feature, LineString } from 'geojson'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cities, roads } from '../data/network'
import { distance, roadLabel, rupees } from '../lib/format'
import { roadPath, type LngLat } from '../lib/geo'
import type { Route, Settled } from '../lib/types'
import { placeLabels, popupAnchor, type CityPin, type TollTag } from './labels'
import { loadStyle } from './mapStyle'

const cityById = new Map(cities.map((c) => [c.id, c]))
const paths = new Map(roads.map((r) => [r.id, roadPath(r, cityById)]))

const COLOR = { route: '#35dcc4', pass: '#ffd45c', toll: '#ff7d6b', free: '#7e9a9f' }

interface Props {
  from: string
  to: string
  route: Route | null
  /** While set, the map replays these search states instead of showing the route */
  replay: Settled[] | null
  padding: { top: number; right: number; bottom: number; left: number }
  onPick: (role: 'from' | 'to', city: string) => void
  onReplayStep: (step: number) => void
  onReplayEnd: () => void
}

type Line = Feature<LineString, { pass: boolean }>

const collection = <T extends Feature>(features: T[]) => ({
  type: 'FeatureCollection' as const,
  features,
})

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') {
  const node = document.createElement(tag)
  node.className = className
  node.textContent = text
  return node
}

export default function MapView(props: Props) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const pins = useRef(new Map<string, CityPin>())
  const tags = useRef<TollTag[]>([])
  const popup = useRef<Popup | null>(null)
  const routePath = useRef<LngLat[]>([])
  // Map event handlers are created once, so they read the newest props from here.
  const latest = useRef(props)
  useEffect(() => {
    latest.current = props
  })

  const [ready, setReady] = useState(false)
  const [offline, setOffline] = useState(false)
  const [failed, setFailed] = useState(false)

  const { from, to, route, replay, padding } = props
  // Changes only when the drawn path changes, so moving the fuel slider does
  // not restart the route animation unless a different road wins.
  const pathKey = route?.legs.map((l) => `${l.from}>${l.to}${l.passUsed ? '*' : ''}`).join() ?? ''
  const legs = useMemo(() => route?.legs ?? [], [pathKey])
  const relabel = useCallback(() => {
    const map = mapRef.current
    if (map) placeLabels(map, [...pins.current.values()], tags.current, routePath.current)
  }, [])

  // Create the map once.
  useEffect(() => {
    let cancelled = false
    let map: MapLibreMap | undefined

    const openPopup = (at: LngLat, content: HTMLElement) => {
      popup.current?.remove()
      const show = (anchor: PositionAnchor) =>
        new Popup({ closeButton: false, offset: 12, maxWidth: '240px', anchor })
          .setLngLat(at)
          .setDOMContent(content)
          .addTo(map!)
      // The popup has to be on screen once before its size is known.
      popup.current = show('bottom')
      const { offsetWidth, offsetHeight } = popup.current.getElement()
      const anchor = popupAnchor(map!, at, offsetWidth, offsetHeight)
      if (anchor !== 'bottom') {
        popup.current.remove()
        popup.current = show(anchor)
      }
    }

    loadStyle().then((loaded) => {
      if (cancelled || !container.current) return
      setOffline(loaded.offline)
      try {
        map = new MapLibreMap({
          container: container.current,
          style: loaded.style,
          center: [80, 22.5],
          zoom: 3.8,
          attributionControl: false,
          dragRotate: false,
          pitchWithRotate: false,
        })
      } catch (error) {
        console.error(error)
        setFailed(true)
        return
      }
      mapRef.current = map
      map.touchZoomRotate.disableRotation()
      map.addControl(new AttributionControl({ compact: false }), 'bottom-right')

      map.once('style.load', () => {
        const m = map!
        // The app draws its own city names, so hide the basemap's to avoid doubles.
        // Border lines are hidden too: OpenStreetMap draws disputed borders by
        // control on the ground, which differs from India's official map.
        for (const layer of m.getStyle().layers) {
          if (/^(place_|highway_name|boundary)/.test(layer.id)) {
            m.setLayoutProperty(layer.id, 'visibility', 'none')
          }
        }

        m.addSource('roads', {
          type: 'geojson',
          data: collection(
            roads.map((r) => ({
              type: 'Feature' as const,
              properties: { id: r.id, toll: r.toll > 0 },
              geometry: { type: 'LineString' as const, coordinates: paths.get(r.id)! },
            })),
          ),
        })
        m.addSource('route', { type: 'geojson', data: collection<Line>([]) })

        const round = { 'line-cap': 'round', 'line-join': 'round' } as const
        m.addLayer({
          id: 'roads',
          type: 'line',
          source: 'roads',
          layout: round,
          paint: {
            'line-color': ['case', ['get', 'toll'], COLOR.toll, COLOR.free],
            'line-opacity': ['case', ['get', 'toll'], 0.42, 0.34],
            'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.9, 7, 1.5],
          },
        })
        m.addLayer({
          id: 'roads-hit',
          type: 'line',
          source: 'roads',
          paint: { 'line-width': 16, 'line-opacity': 0 },
        })
        const routeColor = ['case', ['get', 'pass'], COLOR.pass, COLOR.route] as const
        m.addLayer({
          id: 'route-glow',
          type: 'line',
          source: 'route',
          layout: round,
          paint: {
            'line-color': [...routeColor] as never,
            'line-width': 14,
            'line-blur': 10,
            'line-opacity': 0.5,
          },
        })
        m.addLayer({
          id: 'route-line',
          type: 'line',
          source: 'route',
          filter: ['!', ['get', 'pass']],
          layout: round,
          paint: { 'line-color': COLOR.route, 'line-width': 4 },
        })
        m.addLayer({
          id: 'route-pass',
          type: 'line',
          source: 'route',
          filter: ['get', 'pass'],
          paint: { 'line-color': COLOR.pass, 'line-width': 4.5, 'line-dasharray': [1.6, 0.8] },
        })

        for (const city of cities) {
          const button = element('button', 'pin')
          button.type = 'button'
          button.setAttribute('aria-label', `${city.name}, set as start or destination`)
          const name = element('span', 'pin-name', city.name)
          button.append(element('i', 'pin-dot'), name)
          button.addEventListener('click', (event) => {
            event.stopPropagation()
            const menu = element('div', 'menu')
            menu.append(element('strong', '', city.name))
            for (const [role, text] of [
              ['from', 'Start here'],
              ['to', 'End here'],
            ] as const) {
              const choice = element('button', '', text)
              choice.type = 'button'
              choice.addEventListener('click', () => {
                latest.current.onPick(role, city.id)
                popup.current?.remove()
              })
              menu.append(choice)
            }
            openPopup(city.coord, menu)
          })
          new Marker({ element: button }).setLngLat(city.coord).addTo(m)
          button.dataset.major = String(Boolean(city.major))
          pins.current.set(city.id, {
            element: button,
            name,
            coord: city.coord,
            major: Boolean(city.major),
            sizes: new Map(),
          })
        }

        m.on('click', 'roads-hit', (event) => {
          const road = roads.find((r) => r.id === event.features?.[0]?.properties.id)
          if (!road) return
          const info = element('div', 'menu')
          info.append(
            element(
              'strong',
              '',
              `${cityById.get(road.from)!.name} to ${cityById.get(road.to)!.name}`,
            ),
            element('span', '', `${roadLabel[road.kind]}, ${distance(road.km)}`),
            element('span', '', road.toll ? `Toll ${rupees(road.toll)}` : 'No toll'),
          )
          openPopup([event.lngLat.lng, event.lngLat.lat], info)
        })
        m.on('mouseenter', 'roads-hit', () => (m.getCanvas().style.cursor = 'pointer'))
        m.on('mouseleave', 'roads-hit', () => (m.getCanvas().style.cursor = ''))
        m.on('move', relabel)
        m.on('resize', relabel)
        document.fonts.ready.then(() => {
          if (cancelled) return
          // Sizes measured with the fallback font are wrong once the real one loads.
          pins.current.forEach((pin) => pin.sizes.clear())
          relabel()
        })

        setReady(true)
      })
    })

    return () => {
      cancelled = true
      map?.remove()
      mapRef.current = null
      pins.current.clear()
      tags.current = []
      setReady(false)
    }
  }, [relabel])

  // Keep the trip in view, clear of the panel.
  const bounds = useMemo(() => {
    // A replay spreads well beyond the route, so show everywhere it reaches.
    const points = replay
      ? replay.map((s) => cityById.get(s.city)!.coord)
      : legs.length
        ? legs.flatMap((leg) => paths.get(leg.road.id)!)
        : cities.map((c) => c.coord)
    return points.reduce((b, p) => b.extend(p), new LngLatBounds(points[0], points[0]))
  }, [legs, replay])

  const { right, bottom, left } = padding
  // The basemap notice sits under the legend, so the trip has to start below it.
  const top = padding.top + (offline || failed ? 40 : 0)
  useEffect(() => {
    if (!ready) return
    const map = mapRef.current!
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const fit = (duration: number) =>
      map.fitBounds(bounds, { padding: { top, right, bottom, left }, duration, maxZoom: 8 })
    // MapLibre notices a new container size a moment late, so refit when it does.
    const refit = () => fit(0)

    fit(still ? 0 : 800)
    // The view may not move at all, so place labels again regardless.
    relabel()
    map.on('resize', refit)
    return () => {
      map.off('resize', refit)
    }
  }, [ready, bounds, top, right, bottom, left, relabel])

  // Draw the route, or replay the search.
  useEffect(() => {
    if (!ready) return
    const map = mapRef.current!
    const source = map.getSource<GeoJSONSource>('route')!
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let frame = 0
    let timer = 0

    popup.current?.remove()
    routePath.current = replay ? [] : legs.flatMap((l) => paths.get(l.road.id)!)
    tags.current.forEach((t) => t.marker.remove())
    tags.current = []

    const onRoute = new Set(replay ? [] : legs.flatMap((l) => [l.from, l.to]))
    for (const [id, pin] of pins.current) {
      pin.element.dataset.role =
        id === from ? 'start' : id === to ? 'end' : onRoute.has(id) ? 'via' : 'idle'
      delete pin.element.dataset.search
    }

    if (replay) {
      source.setData(collection<Line>([]))
      relabel()
      let step = 0
      let previous: HTMLElement | undefined
      // A long search visits hundreds of states, so show several per tick and
      // keep the whole replay to a few seconds.
      const batch = Math.max(1, Math.ceil(replay.length / 110))
      const delay = Math.max(40, Math.min(110, 4500 / replay.length))
      timer = window.setInterval(() => {
        if (step >= replay.length) {
          window.clearInterval(timer)
          latest.current.onReplayEnd()
          return
        }
        const next = Math.min(replay.length, step + batch)
        for (; step < next; step++) {
          if (previous) previous.dataset.search = 'seen'
          previous = pins.current.get(replay[step].city)!.element
          previous.dataset.search = 'now'
        }
        latest.current.onReplayStep(step)
      }, delay)
    } else {
      for (const leg of legs) {
        if (!leg.road.toll) continue
        const tag = element('div', leg.passUsed ? 'tag tag-pass' : 'tag')
        if (leg.passUsed) {
          tag.append(element('s', '', rupees(leg.road.toll)), element('b', '', 'Free'))
        } else {
          tag.textContent = rupees(leg.road.toll)
        }
        const path = paths.get(leg.road.id)!
        const marker = new Marker({ element: tag })
          .setLngLat(path[Math.floor(path.length / 2)])
          .addTo(map)
        tags.current.push({ marker, path, passUsed: leg.passUsed })
      }
      relabel()

      const lengths = legs.map((l) => l.road.km)
      const total = lengths.reduce((a, b) => a + b, 0)
      const draw = (progress: number) => {
        let remaining = progress * total
        const features: Line[] = []
        legs.forEach((leg, i) => {
          if (remaining <= 0) return
          const path = paths.get(leg.road.id)!
          const directed = leg.from === leg.road.from ? path : [...path].reverse()
          const share = Math.min(1, remaining / lengths[i])
          const points = Math.max(2, Math.ceil(share * (directed.length - 1)) + 1)
          features.push({
            type: 'Feature',
            properties: { pass: leg.passUsed },
            geometry: { type: 'LineString', coordinates: directed.slice(0, points) },
          })
          remaining -= lengths[i]
        })
        source.setData(collection(features))
      }
      const start = performance.now()
      const tick = (now: number) => {
        const t = still ? 1 : Math.max(0, Math.min(1, (now - start) / 900))
        draw(1 - (1 - t) ** 3)
        if (t < 1) frame = requestAnimationFrame(tick)
      }
      if (legs.length) frame = requestAnimationFrame(tick)
      else source.setData(collection<Line>([]))
    }

    return () => {
      cancelAnimationFrame(frame)
      window.clearInterval(timer)
    }
  }, [ready, from, to, legs, replay, relabel])

  return (
    <div className="map-wrap">
      <div ref={container} className="map" role="region" aria-label="Road map with the chosen route" />
      {(offline || failed) && (
        <p className="map-notice glass" role="status" data-obstacle>
          {failed
            ? 'This browser could not start the map. Route results still work.'
            : 'Basemap unavailable. Showing the road network only.'}
        </p>
      )}
    </div>
  )
}
