import { cities } from '../data/network'
import type { Place } from './types'

export const cityPlaces: Place[] = cities.map((city) => ({
  id: `city:${city.id}`,
  name: city.name,
  detail: city.state,
  coord: city.coord,
  cityId: city.id,
}))

const byCity = new Map(cityPlaces.map((place) => [place.cityId, place]))

export const cityPlace = (cityId: string) => byCity.get(cityId)!
