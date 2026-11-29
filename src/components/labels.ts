import type { Map as MapLibreMap, Marker } from 'maplibre-gl'
import type { LngLat } from '../lib/geo'

export interface CityPin {
  element: HTMLElement
  name: HTMLElement
  coord: LngLat
}

export interface TollTag {
  marker: Marker
  path: LngLat[]
  passUsed: boolean
}

type Box = [left: number, top: number, right: number, bottom: number]

const overlaps = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
const clear = (box: Box, others: Box[]) => !others.some((other) => overlaps(box, other))
const around = (x: number, y: number, rx: number, ry = rx): Box => [x - rx, y - ry, x + rx, y + ry]

/**
 * HTML markers do not avoid each other, so place them greedily by importance:
 * trip ends, then cities on the route, then toll tags, then every other city.
 * Anything that has no free spot is hidden.
 */
export function placeLabels(
  map: MapLibreMap,
  pins: CityPin[],
  tags: TollTag[],
  routePath: LngLat[],
) {
  const frame = map.getContainer().getBoundingClientRect()

  // Floating panels cover the map, so nothing should be placed under them.
  const taken: Box[] = [...document.querySelectorAll('[data-obstacle]')].map((node) => {
    const r = node.getBoundingClientRect()
    return [r.left - frame.left, r.top - frame.top, r.right - frame.left, r.bottom - frame.top]
  })

  // City names also stay off the route line. Toll tags are meant to sit on it.
  const line: Box[] = routePath.map((point) => {
    const { x, y } = map.project(point)
    return around(x, y, 3)
  })

  const role = (pin: CityPin) => pin.element.dataset.role
  const addDot = (pin: CityPin) => {
    const { x, y } = map.project(pin.coord)
    taken.push(around(x, y, role(pin) === 'idle' ? 5 : 9))
  }

  const placeName = (pin: CityPin, required: boolean) => {
    const { x, y } = map.project(pin.coord)
    const w = pin.name.offsetWidth
    const h = pin.name.offsetHeight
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
    pin.element.dataset.label = fit ? fit[0] : 'hidden'
    if (fit) taken.push(fit[1])
  }

  const ends = pins.filter((p) => role(p) === 'start' || role(p) === 'end')
  const via = pins.filter((p) => role(p) === 'via')
  const idle = pins.filter((p) => role(p) === 'idle')

  ends.forEach(addDot)
  via.forEach(addDot)
  ends.forEach((p) => placeName(p, true))
  via.forEach((p) => placeName(p, false))

  // Pass tags matter most, so they get first pick.
  for (const tag of [...tags].sort((a, b) => Number(b.passUsed) - Number(a.passUsed))) {
    const element = tag.marker.getElement()
    const w = element.offsetWidth
    const h = element.offsetHeight
    const spots = [0, -17, 17].flatMap((dy) =>
      [0.5, 0.36, 0.64, 0.25, 0.75].map((t) => ({ t, dy })),
    )
    const placed = spots.some(({ t, dy }) => {
      const coord = tag.path[Math.round(t * (tag.path.length - 1))]
      const { x, y } = map.project(coord)
      const box = around(x, y + dy, w / 2 + 2, h / 2 + 1)
      if (!clear(box, taken)) return false
      tag.marker.setLngLat(coord).setOffset([0, dy])
      taken.push(box)
      return true
    })
    element.classList.toggle('is-crowded', !placed)
  }

  idle.forEach(addDot)
  idle.forEach((p) => placeName(p, false))
}
