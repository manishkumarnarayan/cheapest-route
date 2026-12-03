import { useMemo, useRef, useState } from 'react'
import type { LngLat, Network, Route, Settled } from '../lib/types'

/** The longest side of the drawing, so labels keep one size for every trip. */
const SIZE = 600

interface Props {
  network: Network
  /** Live roads have real shapes and no listed cities to click */
  live: boolean
  route: Route | null
  from?: { coord: LngLat; name: string }
  to?: { coord: LngLat; name: string }
  replay: { key: number; states: Settled[] } | null
  /** Clicking a listed city, sample map only */
  onPick?: (cityId: string) => void
}

const pointsOf = (coords: LngLat[], project: (c: LngLat) => [number, number]) =>
  coords.map((c) => project(c).map((n) => n.toFixed(1)).join(',')).join(' ')

export default function SvgMap({ network, live, route, from, to, replay, onPick }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const [tip, setTip] = useState<{ name: string; x: number; y: number } | null>(null)

  const frame = useMemo(() => {
    const coords: LngLat[] = network.cities.map((c) => c.coord)
    if (live) for (const r of network.roads) if (r.path) coords.push(...r.path)
    if (from) coords.push(from.coord)
    if (to) coords.push(to.coord)
    const lons = coords.map((c) => c[0])
    const lats = coords.map((c) => c[1])
    const pad = live ? 0.06 : 0
    const spanLon = Math.max(0.3, Math.max(...lons) - Math.min(...lons))
    const spanLat = Math.max(0.3, Math.max(...lats) - Math.min(...lats))
    const margin = live ? 0 : 1.2
    const lonMin = Math.min(...lons) - spanLon * pad - margin
    // Live trips leave room at the top for the replay button.
    const top = live ? spanLat * 0.25 : 0
    const latMax = Math.max(...lats) + spanLat * pad + margin + top
    const lonSpan = spanLon * (1 + 2 * pad) + 2 * margin
    const latSpan = spanLat * (1 + 2 * pad) + 2 * margin + top
    const kx = Math.cos((((latMax + latSpan / 2) * Math.PI) / 180))
    const scale = SIZE / Math.max(lonSpan * kx, latSpan)
    const project = ([lon, lat]: LngLat): [number, number] => [
      (lon - lonMin) * kx * scale,
      (latMax - lat) * scale,
    ]
    return { project, width: lonSpan * kx * scale, height: latSpan * scale }
  }, [network, live, from, to])

  const { project, width, height } = frame
  const where = useMemo(() => new Map(network.cities.map((c) => [c.id, c.coord])), [network])

  const lines = useMemo(() => {
    return network.roads
      .map((road) => {
        const coords =
          road.path ?? [where.get(road.from), where.get(road.to)].filter((c): c is LngLat => !!c)
        return { id: road.id, toll: road.toll > 0, points: pointsOf(coords, project) }
      })
      .sort((a, b) => Number(a.toll) - Number(b.toll))
  }, [network, where, project])

  const legs = useMemo(
    () =>
      (route?.legs ?? []).map((leg) => {
        const { road } = leg
        const coords = road.path
          ? leg.from === road.from
            ? road.path
            : [...road.path].reverse()
          : [where.get(leg.from), where.get(leg.to)].filter((c): c is LngLat => !!c)
        return { id: road.id, pass: leg.passUsed, points: pointsOf(coords, project) }
      }),
    [route, where, project],
  )

  const sign = legs.map((l) => l.id + (l.pass ? 'p' : '')).join('|')
  const pulses = (replay?.states ?? [])
    .map((s) => where.get(s.city))
    .filter((c): c is LngLat => !!c)
  const per = pulses.length ? Math.min(28, 1900 / pulses.length) : 0
  const lead = replay && pulses.length > 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches ? pulses.length * per + 500 : 0
  const step = legs.length ? Math.min(70, 900 / legs.length) : 0

  const pins = [
    from && { at: project(from.coord), name: from.name, color: '#ffd45c' },
    to && { at: project(to.coord), name: to.name, color: '#35dcc4' },
  ].filter((p): p is { at: [number, number]; name: string; color: string } => !!p)

  const showTip = (event: React.PointerEvent, name: string) => {
    if (event.pointerType !== 'mouse') return
    const box = svg.current?.parentElement?.getBoundingClientRect()
    const target = (event.currentTarget as SVGElement).getBoundingClientRect()
    if (!box) return
    setTip({ name, x: target.left - box.left + target.width / 2, y: target.top - box.top })
  }

  return (
    <>
      <svg
        ref={svg}
        viewBox={`0 0 ${width.toFixed(0)} ${height.toFixed(0)}`}
        role="img"
        aria-label={
          live
            ? 'Map of the roads found between the two places, with the cheapest route drawn on them'
            : 'Map of the sample road network with the cheapest route drawn on it'
        }
      >
        <g>
          {lines.map((l) => (
            <polyline
              key={l.id}
              className={`road${live ? ' live' : ''} ${l.toll ? 'toll' : 'free'}`}
              fill="none"
              points={l.points}
            />
          ))}
          {!live &&
            network.cities.map((c) => {
              const [x, y] = project(c.coord)
              return <circle key={c.id} className="dot" cx={x} cy={y} r={1.6} opacity={0.55} />
            })}
        </g>
        <g key={replay?.key ?? 0}>
          {pulses.map((c, i) => {
            const [x, y] = project(c)
            return (
              <circle
                key={i}
                className="scan"
                cx={x}
                cy={y}
                r={3}
                style={{ animationDelay: `${Math.round(i * per)}ms` }}
              />
            )
          })}
        </g>
        <g key={`${sign}|${replay?.key ?? 0}`}>
          {legs.map((l, i) => (
            <polyline
              key={i}
              className={`lp-leg ${l.pass ? 'pass' : 'lp-paid'} in`}
              points={l.points}
              style={{
                animationDelay: `${Math.round(lead + i * step)}ms`,
                opacity: 0,
                animationFillMode: 'both',
              }}
            />
          ))}
        </g>
        <g>
          {pins.map(({ at: [x, y], name, color }) => {
            const left = x > width * 0.62
            return (
              <g key={name + color}>
                <circle className="lp-pin" cx={x} cy={y} r={8} fill={color} />
                <text
                  className="pinlabel"
                  x={x + (left ? -14 : 14)}
                  y={y + 7}
                  textAnchor={left ? 'end' : 'start'}
                >
                  {name}
                </text>
              </g>
            )
          })}
        </g>
        {!live && onPick && (
          <g>
            {network.cities.map((c) => {
              const [x, y] = project(c.coord)
              return (
                <circle
                  key={c.id}
                  className="hit"
                  cx={x}
                  cy={y}
                  r={9}
                  onClick={() => onPick(c.id)}
                  onPointerEnter={(e) => showTip(e, c.name)}
                  onPointerLeave={() => setTip(null)}
                />
              )
            })}
          </g>
        )}
      </svg>
      <div
        className={tip ? 'tip on' : 'tip'}
        role="presentation"
        style={tip ? { left: tip.x, top: tip.y } : undefined}
      >
        {tip?.name}
      </div>
    </>
  )
}
