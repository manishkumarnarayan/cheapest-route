import { motion } from 'motion/react'
import { rupees } from '../lib/format'
import type { Route } from '../lib/types'

interface Props {
  routes: (Route | null)[]
  passes: number
  onChange: (passes: number) => void
}

/** The pass selector doubles as a chart of the cheapest total for each count. */
export default function PassLadder({ routes, passes, onChange }: Props) {
  const highest = Math.max(1, ...routes.map((r) => r?.cost ?? 0))
  const useful = routes.at(-1)?.passesUsed ?? 0

  return (
    <fieldset className="block ladder">
      <legend>Free passes you have</legend>
      <p className="hint">Each pass cancels the toll on one road. Bars show your total.</p>
      <div className="rungs">
        {routes.map((route, k) => (
          <label key={k} className={k === passes ? 'rung is-on' : 'rung'}>
            <input
              type="radio"
              name="passes"
              className="sr-only"
              checked={k === passes}
              onChange={() => onChange(k)}
              aria-label={`${k} passes${route ? `, total ${rupees(route.cost)}` : ''}`}
            />
            <span className="rung-cost">{route ? rupees(route.cost) : 'None'}</span>
            <span className="rung-track">
              <motion.span
                className="rung-bar"
                initial={false}
                animate={{ height: `${((route?.cost ?? 0) / highest) * 100}%` }}
                transition={{ type: 'spring', stiffness: 220, damping: 28 }}
              />
            </span>
            <span className="rung-count">{k}</span>
          </label>
        ))}
      </div>
      <p className="hint" aria-live="polite">
        {useful === 0
          ? 'Passes do not lower the price of this trip.'
          : passes > useful
            ? `Only ${useful} ${useful === 1 ? 'pass helps' : 'passes help'} on this trip.`
            : `Passes stop helping after ${useful}.`}
      </p>
    </fieldset>
  )
}
