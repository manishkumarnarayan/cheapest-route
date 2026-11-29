import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react'
import { useEffect } from 'react'
import { rupees } from '../lib/format'

/** Counts from the old price to the new one, so a change is easy to notice. */
export default function AnimatedRupees({ value }: { value: number }) {
  const amount = useMotionValue(value)
  const text = useTransform(amount, rupees)
  const still = useReducedMotion()

  useEffect(() => {
    const controls = animate(amount, value, { duration: still ? 0 : 0.5, ease: 'easeOut' })
    return () => controls.stop()
  }, [amount, value, still])

  return (
    <>
      <motion.span aria-hidden="true">{text}</motion.span>
      <span className="sr-only">{rupees(value)}</span>
    </>
  )
}
