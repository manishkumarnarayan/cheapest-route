import { Suspense, lazy, useEffect } from 'react'
import Landing from './landing/Landing'
import { useView } from './nav'

// The planner carries MapLibre, which is about 1 MB. It is only fetched when needed.
const PlannerView = lazy(() => import('./PlannerView'))

const TITLES = {
  landing: 'Tollwise: cheapest road route planner for free toll passes',
  planner: 'Tollwise: cheapest route with free passes',
}

/** Landing page first. The planner is the second view. */
export default function Root() {
  const view = useView()

  useEffect(() => {
    document.documentElement.dataset.view = view
    document.title = TITLES[view]
  }, [view])

  return view === 'planner' ? (
    <Suspense fallback={<div className="booting" role="status">Loading the planner</div>}>
      <PlannerView />
    </Suspense>
  ) : (
    <Landing />
  )
}
