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
import { distance, roadLabel, rupees } from '../lib/format'
import { roadPath, type LngLat } from '../lib/geo'
import type { Network, Road, Route, Settled } from '../lib/types'
import { placeLabels, popupAnchor, type CityPin, type TollTag } from './labels'
import { loadStyle } from './mapStyle'

const LIVE_CREDIT = [
  'Routes by <a href="https://project-osrm.org" target="_blank" rel="noopener">OSRM</a>',
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>',
  '<a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Fix the map</a>',
]

/** "NH 48" for a live road, or null if OpenStreetMap gives it no name. */
function mainName(road: Road) {
  const parts = [...(road.parts ?? [])].sort((a, b) => b.km - a.km)
  const named = parts.find((p) => p.ref || p.name)
  return named ? named.ref || named.name : null
}

const COLOR = { route: '#35dcc4', pass: '#ffd45c', toll: '#ff7d6b', free: '#7e9a9f' }

// Where along a road its toll label may sit, best first. A live toll is charged
// where its road starts, so the label stays near that end.
const SPOTS = { sample: [0.5, 0.36, 0.64, 0.25, 0.75], live: [0, 0.12, 0.25] }

/** Enough points to keep names off the route line, without projecting thousands. */
const thin = (path: LngLat[], most = 500) =>
  path.filter((_, i) => i % Math.ceil(path.length / most) === 0)

interface Props {
  /** The roads on show: the built-in sample map, or live candidates */
  network: Network
  live: boolean
  /** City ids of the trip ends. Unknown on the sample map for searched places. */
  from?: string
  to?: string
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
  const roadsById = useRef(new Map<string, Road>())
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

  const { network, live, from, to, route, replay, padding } = props
  const cityById = useMemo(() => new Map(network.cities.map((c) => [c.id, c])), [network])
  const paths = useMemo(
    () => new Map(network.roads.map((r) => [r.id, r.path ?? roadPath(r, cityById)])),
    [network, cityById],
  )
  // Changes only when the drawn path changes, so moving the fuel slider does
  // not restart the route animation unless a different road wins.
  const pathKey = route?.legs.map((l) => `${l.road.id}${l.passUsed ? '*' : ''}`).join() ?? ''
  const legs = useMemo(() => route?.legs ?? [], [pathKey, network])
  const drawn = useRef('')
  const relabel = useCallback(() => {
    const map = mapRef.current
    if (map) placeLabels(map, [...pins.current.values()], tags.current, routePath.current)
  }, [])

  const openPopupRef = useRef<(at: LngLat, content: HTMLElement) => void>(null)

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

    openPopupRef.current = openPopup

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

      map.once('style.load', () => {
        const m = map!
        // Border lines are hidden: OpenStreetMap draws disputed borders by control
        // on the ground, which differs from India's official map.
        for (const layer of m.getStyle().layers) {
          if (/^(highway_name|boundary)/.test(layer.id)) {
            m.setLayoutProperty(layer.id, 'visibility', 'none')
          }
        }

        m.addSource('roads', { type: 'geojson', data: collection<Feature>([]) })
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

        m.on('click', 'roads-hit', (event) => {
          const road = roadsById.current.get(event.features?.[0]?.properties.id as string)
          if (!road) return
          const name = (id: string) =>
            latest.current.network.cities.find((c) => c.id === id)?.name
          const onLive = latest.current.live
          const info = element('div', 'menu')
          info.append(
            element(
              'strong',
              '',
              onLive ? (mainName(road) ?? 'Local road') : `${name(road.from)} to ${name(road.to)}`,
            ),
            element(
              'span',
              '',
              onLive ? distance(road.km) : `${roadLabel[road.kind]}, ${distance(road.km)}`,
            ),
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

  // Show the roads and cities of the current network.
  useEffect(() => {
    if (!ready) return
    const map = mapRef.current!
    roadsById.current = new Map(network.roads.map((r) => [r.id, r]))
    popup.current?.remove()
    map.getSource<GeoJSONSource>('roads')!.setData(
      collection(
        network.roads.map((r) => ({
          type: 'Feature' as const,
          properties: { id: r.id, toll: r.kind !== 'free' },
          geometry: { type: 'LineString' as const, coordinates: paths.get(r.id)! },
        })),
      ),
    )

    for (const city of network.cities) {
      // Only the sample map's cities can be picked from the map.
      const clickable = !live
      const node = element(clickable ? 'button' : 'div', 'pin')
      const name = element('span', 'pin-name', city.name)
      node.append(element('i', 'pin-dot'), name)
      node.dataset.major = String(Boolean(city.major))
      if (city.junction) {
        node.dataset.junction = 'true'
        node.setAttribute('aria-hidden', 'true')
      }
      if (node instanceof HTMLButtonElement) {
        node.type = 'button'
        node.setAttribute('aria-label', `${city.name}, set as start or destination`)
        node.addEventListener('click', (event) => {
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
          openPopupRef.current?.(city.coord, menu)
        })
      }
      const marker = new Marker({ element: node }).setLngLat(city.coord).addTo(map)
      // MapLibre labels every marker for screen readers, which junctions do not need.
      if (city.junction) node.removeAttribute('aria-label')
      pins.current.set(city.id, {
        marker,
        element: node,
        name,
        coord: city.coord,
        major: Boolean(city.major),
        junction: Boolean(city.junction),
        sizes: new Map(),
      })
    }

    const shown = pins.current
    return () => {
      shown.forEach((pin) => pin.marker.remove())
      shown.clear()
    }
  }, [ready, network, live, paths])

  // The app names the sample cities itself, so the basemap's place names would
  // double up there. Live roads need them for context.
  useEffect(() => {
    if (!ready) return
    const map = mapRef.current!
    for (const layer of map.getStyle().layers) {
      if (layer.id.startsWith('place_')) {
        map.setLayoutProperty(layer.id, 'visibility', live ? 'visible' : 'none')
      }
    }
    const credit = new AttributionControl({
      compact: false,
      customAttribution: live ? LIVE_CREDIT : undefined,
    })
    map.addControl(credit, 'bottom-right')
    return () => {
      // The control is already gone if the whole map has been removed.
      if (mapRef.current === map) map.removeControl(credit)
    }
  }, [ready, live])

  // Keep the trip in view, clear of the panel.
  const bounds = useMemo(() => {
    // A replay spreads well beyond the route, so show everywhere it reaches.
    // Without a route, show the trip ends, or failing that every city.
    const ends = network.cities.filter((c) => c.id === from || c.id === to)
    const points = replay
      ? replay.flatMap((s) => {
          const city = cityById.get(s.city)
          return city ? [city.coord] : []
        })
      : legs.flatMap((leg) => paths.get(leg.road.id) ?? [])
    const shown: LngLat[] = points.length
      ? points
      : (ends.length === 2 && live ? ends : network.cities).map((c) => c.coord)
    return shown.reduce((b, p) => b.extend(p), new LngLatBounds(shown[0], shown[0]))
  }, [legs, replay, network, cityById, paths, live, from, to])

  const { right, bottom, left } = padding
  // The basemap notice sits under the legend, so the trip has to start below it.
  const top = padding.top + (offline || failed ? 40 : 0)
  useEffect(() => {
    if (!ready) return
    const map = mapRef.current!
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const fit = (duration: number) =>
      map.fitBounds(bounds, {
        padding: { top, right, bottom, left },
        duration,
        // Real road shapes stay informative when zoomed in on a short trip.
        maxZoom: live ? 14 : 8,
      })
    // MapLibre notices a new container size a moment late, so refit when it does.
    const refit = () => fit(0)

    fit(still ? 0 : 800)
    // The view may not move at all, so place labels again regardless.
    relabel()
    map.on('resize', refit)
    return () => {
      map.off('resize', refit)
    }
  }, [ready, bounds, top, right, bottom, left, live, relabel])

  // Draw the route, or replay the search.
  useEffect(() => {
    if (!ready) return
    const map = mapRef.current!
    const source = map.getSource<GeoJSONSource>('route')!
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let frame = 0
    let timer = 0

    popup.current?.remove()
    // Each leg's shape in the direction it is driven.
    const shapes = legs.map((leg) => {
      const path = paths.get(leg.road.id)!
      return leg.from === leg.road.from ? path : [...path].reverse()
    })
    routePath.current = replay ? [] : thin(shapes.flat())
    tags.current.forEach((t) => t.marker.remove())
    tags.current = []

    const onRoute = new Set(replay ? [] : legs.flatMap((l) => [l.from, l.to]))
    for (const [id, pin] of pins.current) {
      pin.element.dataset.role =
        id === from
          ? 'start'
          : id === to
            ? 'end'
            : onRoute.has(id) && !pin.junction
              ? 'via'
              : 'idle'
      delete pin.element.dataset.search
    }

    if (replay) {
      drawn.current = ''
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
          previous = pins.current.get(replay[step].city)?.element
          if (previous) previous.dataset.search = 'now'
        }
        latest.current.onReplayStep(step)
      }, delay)
    } else {
      legs.forEach((leg, i) => {
        if (!leg.road.toll) return
        const tag = element('div', leg.passUsed ? 'tag tag-pass' : 'tag')
        if (live) tag.classList.add('tag-live')
        tag.title = leg.passUsed ? 'Toll cancelled by a pass' : `Toll ${rupees(leg.road.toll)}`
        if (leg.passUsed) {
          tag.append(element('s', '', rupees(leg.road.toll)), element('b', '', 'Free'))
        } else {
          tag.textContent = rupees(leg.road.toll)
        }
        const path = shapes[i]
        const spots = live ? SPOTS.live : SPOTS.sample
        const marker = new Marker({ element: tag })
          .setLngLat(path[Math.round(spots[0] * (path.length - 1))])
          .addTo(map)
        tags.current.push({
          marker,
          path,
          passUsed: leg.passUsed,
          spots,
          aside: live && leg.passUsed,
        })
      })
      relabel()

      const lengths = legs.map((l) => l.road.km)
      const total = lengths.reduce((a, b) => a + b, 0)
      const draw = (progress: number) => {
        let remaining = progress * total
        const features: Line[] = []
        legs.forEach((leg, i) => {
          if (remaining <= 0) return
          const directed = shapes[i]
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
      // Live roads arrive in stages, often without changing the winner. Only a
      // different route is worth animating again.
      let km = 0
      const passes: number[] = []
      for (const leg of legs) {
        if (leg.passUsed) passes.push(Math.round(km))
        km += leg.road.km
      }
      const signature = `${shapes[0]?.[0]}|${shapes.at(-1)?.at(-1)}|${Math.round(km)}|${passes}`
      const instant = still || signature === drawn.current
      const start = performance.now()
      const tick = (now: number) => {
        const t = Math.max(0, Math.min(1, (now - start) / 900))
        draw(1 - (1 - t) ** 3)
        if (t < 1) frame = requestAnimationFrame(tick)
        else drawn.current = signature
      }
      if (!legs.length) source.setData(collection<Line>([]))
      else if (instant) draw(1)
      else frame = requestAnimationFrame(tick)
    }

    return () => {
      cancelAnimationFrame(frame)
      window.clearInterval(timer)
    }
    // `network` and `live` are listed because new pins need their roles again.
  }, [ready, network, live, paths, from, to, legs, replay, relabel])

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
