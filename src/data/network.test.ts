import { describe, expect, it } from 'vitest'
import { cities, roads } from './network'

/** 28 states and the 6 union territories that can be reached by road from the mainland. */
const MAINLAND = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat',
  'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh',
  'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan',
  'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir',
  'Ladakh', 'Puducherry',
]

const ids = new Set(cities.map((c) => c.id))

describe('sample network', () => {
  it('covers every mainland state and union territory', () => {
    expect([...new Set(cities.map((c) => c.state))].sort()).toEqual([...MAINLAND].sort())
  })

  it('has unique cities inside the bounds of India', () => {
    expect(ids.size).toBe(cities.length)
    for (const { coord } of cities) {
      expect(coord[0]).toBeGreaterThan(68)
      expect(coord[0]).toBeLessThan(98)
      expect(coord[1]).toBeGreaterThan(8)
      expect(coord[1]).toBeLessThan(36)
    }
  })

  it('has no broken, duplicated or mispriced roads', () => {
    const pairs = new Set<string>()
    for (const road of roads) {
      expect(ids.has(road.from) && ids.has(road.to), road.id).toBe(true)
      expect(road.from).not.toBe(road.to)
      pairs.add([road.from, road.to].sort().join())
      expect(road.km).toBeGreaterThan(0)
      expect(road.toll > 0, road.id).toBe(road.kind !== 'free')
    }
    expect(pairs.size).toBe(roads.length)
  })

  it('connects every city', () => {
    const seen = new Set([cities[0].id])
    // A Set visits items added during iteration, so this is a full graph walk.
    for (const city of seen) {
      for (const road of roads) {
        if (road.from === city) seen.add(road.to)
        if (road.to === city) seen.add(road.from)
      }
    }
    expect(seen.size).toBe(cities.length)
  })
})
