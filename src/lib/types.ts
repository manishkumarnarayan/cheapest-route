export type RoadKind = 'expressway' | 'highway' | 'free'

export interface City {
  id: string
  name: string
  /** State or union territory */
  state: string
  /** Large cities and capitals are named on the map first */
  major?: boolean
  /** [longitude, latitude], the order MapLibre and GeoJSON use */
  coord: [number, number]
}

/** A two-way road between two cities. */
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
