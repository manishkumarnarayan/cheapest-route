import { AnimatePresence, motion } from 'motion/react'
import { distance, duration, rupees } from '../lib/format'
import type { Row } from '../lib/stretches'
import type { Route } from '../lib/types'

function Toll({ row }: { row: Row }) {
  if (row.passes > 0) {
    return (
      <>
        <b>{row.passes === 1 ? 'Pass used' : `${row.passes} passes used`}</b>
        <s>{rupees(row.saved)}</s>
        {row.paid > 0 && <b className="paid">{rupees(row.paid)}</b>}
      </>
    )
  }
  if (row.paid === 0) return <span>No toll</span>
  return (
    <>
      <b className="paid">{rupees(row.paid)}</b>
      {row.charges > 1 && <span>{row.charges} charges</span>}
    </>
  )
}

export default function Itinerary({ route, rows }: { route: Route; rows: Row[] }) {
  return (
    <section className="block" aria-labelledby="itinerary-title">
      <h2 id="itinerary-title">Your route</h2>
      <ol className="legs">
        <AnimatePresence initial={false} mode="popLayout">
          {rows.map((row) => (
            <motion.li
              key={row.id}
              layout="position"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className={row.passes > 0 ? 'leg is-pass' : 'leg'}
            >
              <div>
                <strong>{row.title}</strong>
                <span>
                  {row.detail && `${row.detail}, `}
                  {distance(row.km)}, {duration(row.hours)}
                </span>
              </div>
              <div className="leg-toll">
                <Toll row={row} />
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
