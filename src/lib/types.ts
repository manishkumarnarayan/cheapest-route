export type RoadKind = 'expressway' | 'highway' | 'free'

/** [longitude, latitude], the order MapLibre and GeoJSON use */
export type LngLat = [number, number]

export interface City {
  id: string
  name: string
  /** State or union territory */
  state: string
  /** Large cities and capitals are named on the map first */
  major?: boolean
  coord: LngLat
  /** A point where live candidate roads meet or split. It has no name. */
  junction?: boolean
}

/** A stretch of a live road that keeps one name. */
export interface RoadPart {
  /** Road number such as "NH 48", if OpenStreetMap has one */
  ref: string
  name: string
  km: number
  hours: number
}

/** A road between two points. It is two-way unless `oneway` is set. */
export interface Road {
  id: string
  from: string
  to: string
  kind: RoadKind
  km: number
  /** Toll in whole rupees. 0 means the road is free. */
  toll: number
  /** Overrides the curve of the drawn line. It does not affect distance or cost. */
  bend?: number
  /** Can only be driven from `from` to `to` */
  oneway?: boolean
  /** Real driving time. Without it, time is estimated from the road kind. */
  hours?: number
  /** Real road shape. Without it, a schematic curve is drawn. */
  path?: LngLat[]
  /** Names along a live road, in driving order */
  parts?: RoadPart[]
}

export interface Network {
  cities: City[]
  roads: Road[]
}

/** One road of a finished route, in the direction it is driven. */
export interface Leg {
  road: Road
  from: string
  to: string
  fuel: number
  passUsed: boolean
}

export interface Route {
  legs: Leg[]
  /** What the trip costs: fuel plus the tolls actually paid */
  cost: number
  fuel: number
  tollPaid: number
  tollSaved: number
  passesUsed: number
  km: number
  hours: number
}

/** A (city, passes used) state at the moment Dijkstra finalised it. */
export interface Settled {
  city: string
  passesUsed: number
}

/** Somewhere a trip can start or end. */
export interface Place {
  id: string
  name: string
  /** State or area, to tell places with the same name apart */
  detail: string
  coord: LngLat
  /** Set for the built-in cities, which also exist on the sample map */
  cityId?: string
}
