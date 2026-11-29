import { motion } from 'motion/react'
import { rupees } from '../lib/format'
import type { Route } from '../lib/types'

interface Props {
  routes: (Route | null)[]
  passes: number
  onChange: (passes: number) => void
  /** What one pass cancels on the roads in use */
  covers: string
}

/** The pass selector doubles as a chart of the cheapest total for each count. */
export default function PassLadder({ routes, passes, onChange, covers }: Props) {
  const base = routes[0]?.cost ?? 0
  const saved = routes.map((r) => (r ? base - r.cost : 0))
  const most = Math.max(1, ...saved)
  const useful = routes.at(-1)?.passesUsed ?? 0

  return (
    <fieldset className="block ladder">
      <legend>Free passes you have</legend>
      <p className="hint">Each pass cancels {covers}. Taller bars save more.</p>
      <div className="rungs">
        {routes.map((route, k) => (
          <label key={k} className={k === passes ? 'rung is-on' : 'rung'}>
            <input
              type="radio"
              name="passes"
              className="sr-only"
              checked={k === passes}
              onChange={() => onChange(k)}
              aria-label={`${k} passes${
                route ? `, total ${rupees(route.cost)}, saves ${rupees(saved[k])}` : ''
              }`}
            />
            <span className="rung-cost">{route ? rupees(route.cost) : 'None'}</span>
            <span className="rung-track">
              <motion.span
                className="rung-bar"
                initial={false}
                animate={{ height: `${(saved[k] / most) * 100}%` }}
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
          : useful === routes.length - 1
            ? `All ${useful} passes get used on this trip.`
            : passes > useful
            ? `Only ${useful} ${useful === 1 ? 'pass helps' : 'passes help'} on this trip.`
            : `Passes stop helping after ${useful}.`}
      </p>
    </fieldset>
  )
}
