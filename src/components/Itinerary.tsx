import { AnimatePresence, motion } from 'motion/react'
import { cities } from '../data/network'
import { SPEED } from '../lib/dijkstra'
import { distance, duration, roadLabel, rupees } from '../lib/format'
import type { Route } from '../lib/types'

const name = new Map(cities.map((c) => [c.id, c.name]))

export default function Itinerary({ route }: { route: Route }) {
  return (
    <section className="block" aria-labelledby="itinerary-title">
      <h2 id="itinerary-title">Your route</h2>
      <ol className="legs">
        <AnimatePresence initial={false} mode="popLayout">
          {route.legs.map((leg) => (
            <motion.li
              key={`${leg.from}-${leg.to}`}
              layout="position"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className={leg.passUsed ? 'leg is-pass' : 'leg'}
            >
              <div>
                <strong>
                  {name.get(leg.from)} to {name.get(leg.to)}
                </strong>
                <span>
                  {roadLabel[leg.road.kind]}, {distance(leg.road.km)},{' '}
                  {duration(leg.road.km / SPEED[leg.road.kind])}
                </span>
              </div>
              <div className="leg-toll">
                {leg.passUsed ? (
                  <>
                    <b>Pass used</b>
                    <s>{rupees(leg.road.toll)}</s>
                  </>
                ) : leg.road.toll ? (
                  <b className="paid">{rupees(leg.road.toll)}</b>
                ) : (
                  <span>No toll</span>
                )}
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
      <dl className="totals">
        <div>
          <dt>Fuel</dt>
          <dd>{rupees(route.fuel)}</dd>
        </div>
        <div>
          <dt>Tolls paid</dt>
          <dd>{rupees(route.tollPaid)}</dd>
        </div>
        <div>
          <dt>Tolls cancelled by passes</dt>
          <dd>{rupees(route.tollSaved)}</dd>
        </div>
      </dl>
    </section>
  )
}
