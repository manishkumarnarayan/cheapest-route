import type { Map as MapLibreMap, Marker, PositionAnchor } from 'maplibre-gl'
import type { LngLat } from '../lib/geo'

export interface CityPin {
  marker: Marker
  /** An unnamed point on live roads, shown only during a search replay */
  junction: boolean
  element: HTMLElement
  name: HTMLElement
  coord: LngLat
  major: boolean
  /** Measured name sizes by role, so panning does not force a layout per city */
  sizes: Map<string, [width: number, height: number]>
}

export interface TollTag {
  marker: Marker
  path: LngLat[]
  passUsed: boolean
  /** Places along the path to try, from 0 (start) to 1 (end), best first */
  spots: number[]
  /** Try beside the line first, so a short stretch stays visible */
  aside: boolean
}

type Box = [left: number, top: number, right: number, bottom: number]

/** Below this zoom only large cities are named, apart from the cities on the route. */
const ALL_NAMES_ZOOM = 5.8

const overlaps = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
const clear = (box: Box, others: Box[]) => !others.some((other) => overlaps(box, other))
const around = (x: number, y: number, rx: number, ry = rx): Box => [x - rx, y - ry, x + rx, y + ry]
const sharedArea = (a: Box, b: Box) =>
  Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
  Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))

/** Areas of the map hidden under floating panels, relative to the map's corner. */
const covered = (frame: DOMRect): Box[] =>
  [...document.querySelectorAll('[data-obstacle]')].map((node) => {
    const r = node.getBoundingClientRect()
    return [r.left - frame.left, r.top - frame.top, r.right - frame.left, r.bottom - frame.top]
  })

/**
 * MapLibre keeps popups inside the map but knows nothing about the panels over
 * it, so pick the side of the point where the most of the popup stays visible.
 */
export function popupAnchor(map: MapLibreMap, at: LngLat, w: number, h: number): PositionAnchor {
  const frame = map.getContainer().getBoundingClientRect()
  const panels = covered(frame)
  const { x, y } = map.project(at)
  const gap = 12
  const box = (left: number, top: number): Box => [left, top, left + w, top + h]
  const options: [PositionAnchor, Box][] = [
    ['bottom', box(x - w / 2, y - gap - h)],
    ['top', box(x - w / 2, y + gap)],
    ['left', box(x + gap, y - h / 2)],
    ['right', box(x - gap - w, y - h / 2)],
    ['bottom-left', box(x + 8, y - 8 - h)],
    ['bottom-right', box(x - 8 - w, y - 8 - h)],
    ['top-left', box(x + 8, y + 8)],
    ['top-right', box(x - 8 - w, y + 8)],
  ]
  // Stop a couple of pixels short of the edges to allow for rounding.
  const view: Box = [2, 2, frame.width - 2, frame.height - 2]
  const hidden = (b: Box) =>
    w * h - sharedArea(b, view) + panels.reduce((sum, panel) => sum + sharedArea(b, panel), 0)
  // The sort is stable, so ties keep the order of preference above.
  return options.sort((a, b) => hidden(a[1]) - hidden(b[1]))[0][0]
}

/**
 * HTML markers do not avoid each other, so place them greedily by importance:
 * trip ends, cities on the route, toll tags, large cities, then the rest.
 * Anything that has no free spot is hidden.
 */
export function placeLabels(
  map: MapLibreMap,
  pins: CityPin[],
  tags: TollTag[],
  routePath: LngLat[],
) {
  const frame = map.getContainer().getBoundingClientRect()
  const far = map.getZoom() < ALL_NAMES_ZOOM
  map.getContainer().classList.toggle('is-far', far)

  // Floating panels cover the map, so nothing should be placed under them.
  const taken = covered(frame)

  // City names also stay off the route line. Toll tags are meant to sit on it.
  const line: Box[] = routePath.map((point) => {
    const { x, y } = map.project(point)
    return around(x, y, 3)
  })

  const role = (pin: CityPin) => pin.element.dataset.role ?? 'idle'
  const show = (pin: CityPin, position: string) => {
    if (pin.element.dataset.label !== position) pin.element.dataset.label = position
  }
  const addDot = (pin: CityPin) => {
    const { x, y } = map.project(pin.coord)
    // Half the space each dot needs, matching the sizes in the stylesheet.
    let radius = role(pin) === 'idle' ? 5 : 9
    if (far) radius = role(pin) === 'idle' ? (pin.major ? 4 : 2) : role(pin) === 'via' ? 5 : 9
    taken.push(around(x, y, radius))
  }

  const placeName = (pin: CityPin, required: boolean) => {
    const { x, y } = map.project(pin.coord)
    if (x < 0 || y < 0 || x > frame.width || y > frame.height) return show(pin, 'hidden')

    let size = pin.sizes.get(role(pin))
    if (!size) {
      size = [pin.name.offsetWidth, pin.name.offsetHeight]
      pin.sizes.set(role(pin), size)
    }
    const [w, h] = size
    const options: [string, Box][] = [
      ['right', [x + 11, y - h / 2, x + 11 + w, y + h / 2]],
      ['left', [x - 11 - w, y - h / 2, x - 11, y + h / 2]],
      ['bottom', [x - w / 2, y + 11, x + w / 2, y + 11 + h]],
      ['top', [x - w / 2, y - 11 - h, x + w / 2, y - 11]],
      // For cities close to the right edge of the screen.
      ['bottom-end', [x + 11 - w, y + 11, x + 11, y + 11 + h]],
      ['top-end', [x + 11 - w, y - 11 - h, x + 11, y - 11]],
    ]
    const inside = ([, box]: [string, Box]) =>
      box[0] >= 4 && box[2] <= frame.width - 4 && box[1] >= 4 && box[3] <= frame.height - 4
    let fit = options.find((o) => inside(o) && clear(o[1], taken) && clear(o[1], line))
    // Trip ends must be named, even if the name has to cross a line.
    if (!fit && required) {
      fit = options.find((o) => inside(o) && clear(o[1], taken)) ?? options.find(inside)
    }
    show(pin, fit ? fit[0] : 'hidden')
    if (!fit) return
    // A little air on both sides, so neighbouring names do not read as one word.
    const [l, t, r, b] = fit[1]
    taken.push([l - 4, t, r + 4, b])
  }

  const ends = pins.filter((p) => role(p) === 'start' || role(p) === 'end')
  const via = pins.filter((p) => role(p) === 'via')
  const idle = pins.filter((p) => role(p) === 'idle' && !p.junction)

  ends.forEach(addDot)
  via.forEach(addDot)
  ends.forEach((p) => placeName(p, true))
  via.forEach((p) => placeName(p, false))

  // Pass tags matter most, so they get first pick.
  for (const tag of [...tags].sort((a, b) => Number(b.passUsed) - Number(a.passUsed))) {
    const element = tag.marker.getElement()
    const w = element.offsetWidth
    const h = element.offsetHeight
    // A tag shrunk to a dot marks an exact point, so it must not drift off it.
    const dot = w < 16
    const side = w / 2 + 12
    const shifts: [number, number][] = dot
      ? [[0, 0]]
      : [
          ...(tag.aside ? ([[side, 0], [-side, 0]] as [number, number][]) : []),
          [0, 0],
          [0, -17],
          [0, 17],
        ]
    const spots = shifts.flatMap((shift) => tag.spots.map((t) => ({ t, shift })))
    const placed = spots.some(({ t, shift: [dx, dy] }) => {
      const coord = tag.path[Math.round(t * (tag.path.length - 1))]
      const { x, y } = map.project(coord)
      const box = around(x + dx, y + dy, w / 2 + (dot ? 0 : 2), h / 2 + (dot ? 0 : 1))
      if (!clear(box, taken)) return false
      tag.marker.setLngLat(coord).setOffset([dx, dy])
      taken.push(box)
      return true
    })
    element.classList.toggle('is-crowded', !placed)
  }

  idle.forEach(addDot)
  idle.filter((p) => p.major).forEach((p) => placeName(p, false))
  for (const pin of idle.filter((p) => !p.major)) {
    if (far) show(pin, 'hidden')
    else placeName(pin, false)
  }
}
