/** Rows for the "Your route" list. */
import { roadLabel } from './format'
import type { City, Leg } from './types'
import { driveHours } from './dijkstra'

export interface Row {
  id: string
  title: string
  detail: string
  km: number
  hours: number
  /** Tolls paid on this row, and how many charges they were */
  paid: number
  charges: number
  /** Tolls cancelled by passes, and how many passes that took */
  saved: number
  passes: number
}

const tolls = ({ road, passUsed }: Leg) => ({
  paid: passUsed ? 0 : road.toll,
  charges: !passUsed && road.toll > 0 ? 1 : 0,
  saved: passUsed ? road.toll : 0,
  passes: passUsed ? 1 : 0,
})

/** On the sample map every leg is a road between two cities. */
export function legRows(legs: Leg[], cities: City[]): Row[] {
  const name = new Map(cities.map((c) => [c.id, c.name]))
  return legs.map((leg) => ({
    id: leg.road.id,
    title: `${name.get(leg.from)} to ${name.get(leg.to)}`,
    detail: roadLabel[leg.road.kind],
    km: leg.road.km,
    hours: driveHours(leg.road),
    ...tolls(leg),
  }))
}

interface Chunk extends Omit<Row, 'id' | 'title' | 'detail'> {
  ref: string
  name: string
  /** Longest single piece, which decides the name after merging */
  longest: number
}

const label = (c: Chunk) => c.ref || c.name

function join(a: Chunk, b: Chunk): Chunk {
  const main = a.longest >= b.longest ? a : b
  return {
    ref: main.ref,
    name: main.name,
    longest: main.longest,
    km: a.km + b.km,
    hours: a.hours + b.hours,
    paid: a.paid + b.paid,
    charges: a.charges + b.charges,
    saved: a.saved + b.saved,
    passes: a.passes + b.passes,
  }
}

const joinSameName = (chunks: Chunk[]) =>
  chunks.reduce<Chunk[]>((list, chunk) => {
    const last = list.at(-1)
    if (last && label(last) === label(chunk)) list[list.length - 1] = join(last, chunk)
    else list.push(chunk)
    return list
  }, [])

/**
 * Live routes are made of many short pieces. Group them by road name, and fold
 * short bits such as city streets into the road next to them.
 */
export function liveRows(legs: Leg[]): Row[] {
  const empty = { paid: 0, charges: 0, saved: 0, passes: 0 }
  let chunks = joinSameName(
    legs.flatMap((leg) =>
      (leg.road.parts ?? []).map((part, i) => ({
        ...part,
        longest: part.km,
        // A toll belongs to the point where its road starts.
        ...(i === 0 ? tolls(leg) : empty),
      })),
    ),
  )

  const shortest = Math.max(3, chunks.reduce((sum, c) => sum + c.km, 0) / 40)
  for (;;) {
    const i = chunks.findIndex((c) => c.km < shortest)
    if (i < 0 || chunks.length < 2) break
    const at = i === 0 ? 0 : i - 1
    chunks.splice(at, 2, join(chunks[at], chunks[at + 1]))
    chunks = joinSameName(chunks)
  }

  return chunks.map(({ ref, name, longest: _, ...rest }, i) => ({
    id: `${i}-${ref || name}`,
    title: ref || name || 'Local roads',
    detail: ref && name ? name : '',
    ...rest,
  }))
}
