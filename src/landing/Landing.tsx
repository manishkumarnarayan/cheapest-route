import { useEffect, useMemo, useRef } from 'react'
import { cities, roads } from '../data/network'
import { solve } from '../lib/dijkstra'
import { rupees } from '../lib/format'
import type { Network, Route } from '../lib/types'
import { viewLink } from '../nav'
import HeroPlanner from './HeroPlanner'
import './landing.css'
import { useScrollEffects } from './useScrollEffects'

const REPO = 'https://github.com/manishkumarnarayan/cheapest-route'
const sample: Network = { cities, roads }

/** A lead paragraph whose words brighten one by one as it is read. */
function Lead({ children }: { children: string }) {
  return (
    <p className="lede" data-words>
      {children.split(/(\s+)/).map((w, i) => (/^\s+$/.test(w) || !w ? w : <span key={i}>{w}</span>))}
    </p>
  )
}

/** Delhi to Lucknow on the sample map, solved with the app's own solver. */
function useComparison() {
  return useMemo(() => {
    const names = new Map(sample.cities.map((c) => [c.id, c.name]))
    const solved = solve(sample, 'delhi', 'lucknow', 7)
    const free = solved.routes[0] as Route
    const planned = solved.routes[2] as Route
    const waived = free.legs
      .map((l) => l.road.toll)
      .sort((a, b) => b - a)
      .slice(0, 2)
      .reduce((a, b) => a + b, 0)
    const stops = (r: Route) => [names.get(r.legs[0].from)!, ...r.legs.map((l) => names.get(l.to)!)]
    return {
      obvious: { cost: free.cost - waived, stops: stops(free) },
      planned: { cost: planned.cost, stops: stops(planned) },
    }
  }, [])
}

function Step({ n, title, children }: { n: number; title: string; children: string }) {
  return (
    <li data-n={n}>
      <div>
        <h3>{title}</h3>
        <p>{children}</p>
      </div>
    </li>
  )
}

const LAYER_Y = [16, 132, 248]
const LAYER_X = [160, 270, 380, 500]
const LAYER_NAMES = ['0 passes used', '1 pass used', '2 passes used']

/** Three copies of the road graph. Layers, pass edges and the best path appear as the steps scroll past. */
function LayerDiagram() {
  const cy = (k: number) => LAYER_Y[k] + 66
  const nodes = (k: number) =>
    LAYER_X.map((x, j) => (
      <circle key={j} className={`dnode${j === 3 ? ' end' : ''}`} cx={x} cy={cy(k)} r={j === 0 || j === 3 ? 11 : 9} />
    ))
  return (
    <svg
      className="how-svg"
      data-step="3"
      viewBox="0 0 560 372"
      role="img"
      aria-label="Three copies of a road graph stacked, one per number of passes used, joined by pass edges that lead down one layer"
    >
      {LAYER_Y.map((y, k) => (
        <g key={k} className={`l${k}`}>
          <rect x={0} y={y} width={560} height={100} rx={14} fill="#0a1215" stroke="#1d2c31" />
          <text className="dtext" x={16} y={y + 32}>
            {LAYER_NAMES[k]}
          </text>
          {[0, 1, 2].map((j) => (
            <line key={j} className="dedge" x1={LAYER_X[j]} y1={cy(k)} x2={LAYER_X[j + 1]} y2={cy(k)} />
          ))}
          {k === 0 && (
            <text className="dtext" x={470} y={y + 50} textAnchor="middle">
              pay toll
            </text>
          )}
        </g>
      ))}
      <path
        className="dbest"
        pathLength={1}
        d={`M${LAYER_X[0]} ${cy(0)} L${LAYER_X[1]} ${cy(0)} L${LAYER_X[2]} ${cy(1)} L${LAYER_X[3]} ${cy(1)}`}
      />
      {[0, 1].map((k) => (
        <path
          key={k}
          className="dpass"
          pathLength={1}
          d={`M${LAYER_X[1]} ${cy(k)} L${LAYER_X[2]} ${cy(k + 1)}`}
        />
      ))}
      <text className="dtext p pe-label" x={446} y={LAYER_Y[1] + 40} textAnchor="middle">
        use a pass
      </text>
      {LAYER_Y.map((_, k) => (
        <g key={k} className={`l${k}`}>
          {nodes(k)}
        </g>
      ))}
    </svg>
  )
}

/** Candidate routes merged into one graph, with the chosen path drawn as you scroll. */
function MergeDiagram() {
  return (
    <svg
      viewBox="0 0 560 340"
      role="img"
      aria-label="Three candidate routes between a start and an end, merged into one graph, with the cheapest path through the merged graph highlighted"
    >
      <path className="cand" d="M110 170 C 160 70, 210 52, 280 60 C 350 68, 410 110, 450 170" />
      <path className="cand" d="M110 170 L 280 170 L 450 170" />
      <path className="cand" d="M110 170 C 160 270, 210 288, 280 280 C 350 272, 410 230, 450 170" />
      <path className="cand" d="M280 60 L 280 170 L 280 280" />
      <path className="pick" pathLength={1} d="M110 170 C 160 270, 210 288, 280 280 L 280 170 L 450 170" />
      {[60, 170, 280].map((y) => (
        <circle key={y} className="dnode" cx={280} cy={y} r={9} />
      ))}
      <circle className="dnode" cx={110} cy={170} r={11} />
      <circle className="dnode end" cx={450} cy={170} r={11} />
      <text className="dtext" x={90} y={178} textAnchor="end" style={{ fill: 'var(--text)' }}>
        Start
      </text>
      <text className="dtext" x={472} y={178} textAnchor="start" style={{ fill: 'var(--text)' }}>
        End
      </text>
    </svg>
  )
}

export default function Landing() {
  const root = useRef<HTMLDivElement>(null)
  const compare = useComparison()
  useScrollEffects(root)

  // Fetch the planner in the background, so it opens at once.
  useEffect(() => {
    const t = setTimeout(() => void import('../PlannerView'), 3000)
    return () => clearTimeout(t)
  }, [])

  const worst = Math.max(compare.obvious.cost, compare.planned.cost)
  const rows = [
    { h: 'Cheapest road, then waive its two biggest tolls', ...compare.obvious, win: false },
    { h: 'Tollwise, with two passes', ...compare.planned, win: true },
  ]
  const open = viewLink('/planner')

  return (
    <div className="lp" ref={root}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <div className="progress" aria-hidden="true" />
      <header className="bar">
        <div className="wrap">
          <div className="top">
            <a className="lp-brand" href="#main" aria-label="Tollwise, top of page">
              <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
                <path d="M5 22 C 10 22, 9 8, 14 8 S 18 20, 23 6" fill="none" stroke="#35dcc4" strokeWidth="3" strokeLinecap="round" />
                <circle cx="5" cy="22" r="3.2" fill="#ffd45c" />
                <circle cx="23" cy="6" r="3.2" fill="#35dcc4" />
              </svg>
              Tollwise
            </a>
            <nav aria-label="Page">
              <a className="link" href="#how">How it works</a>
              <a className="link" href="#live">Live roads</a>
              <a className="link keep" href={REPO} rel="noopener">Code</a>
              <div className="cta-wrap">
                <div>
                  <a className="btn btn-main keep" {...open}>Open the planner</a>
                </div>
              </div>
            </nav>
          </div>
        </div>
      </header>

      <main id="main">
        <section className="hero wrap" aria-labelledby="h1">
          <div className="cols">
            <div className="copy">
              <h1 id="h1">Cheapest route planner for free toll passes</h1>
              <p className="lede">
                Choose two places in India and how many free passes you hold. Tollwise finds the route, and the tolls to cancel, that give the lowest total.
              </p>
              <div className="row">
                <a className="btn btn-main" {...open}>Open the planner</a>
                <a className="btn btn-alt" href={REPO} rel="noopener">View the code</a>
              </div>
              <p className="fact">
                <b>Try it here.</b> Pick a city pair on the sample map, or switch to live roads and search any place in India. Toll prices are made up in both.
              </p>
            </div>
            <HeroPlanner />
          </div>
        </section>

        <section className="alt" id="why" aria-labelledby="h-why">
          <div className="wrap cols even">
            <div className="copy">
              <h2 id="h-why">Waiving the biggest tolls is not the cheapest plan</h2>
              <Lead>
                The obvious method finds the cheapest road first, then spends your passes on its biggest tolls. Once passes are counted, a different road can cost less.
              </Lead>
              <div>
                <div className="big" id="why-num" data-value="28">28%</div>
                <p>of city pairs on the sample map cost more with the obvious method: 3,260 of 11,628, with two passes and fuel at ₹7 per km.</p>
              </div>
              <div className="row">
                <a className="btn btn-alt" href="#planner" onClick={(e) => demo(e)}>Show it on the map</a>
              </div>
            </div>
            <div className="cmp" id="cmp">
              {rows.map((x) => (
                <div className={`cmprow${x.win ? ' win' : ''}`} key={x.h}>
                  <div className="cmphead">
                    <h3>{x.h}</h3>
                    <strong>{rupees(x.cost)}</strong>
                  </div>
                  <div className="meter">
                    <i style={{ width: `${((x.cost / worst) * 100).toFixed(1)}%` }} data-w={`${((x.cost / worst) * 100).toFixed(1)}%`} />
                  </div>
                  <div className="chips">
                    {x.stops.map((s, i) => (
                      <span key={i}>{s}</span>
                    ))}
                  </div>
                </div>
              ))}
              <p>Delhi to Lucknow, fuel at ₹7 per km. Using the passes well costs {rupees(compare.obvious.cost - compare.planned.cost)} less.</p>
            </div>
          </div>
        </section>

        <section id="how" aria-labelledby="h-how">
          <div className="wrap cols how">
            <div className="copy">
              <h2 id="h-how">One search that counts your passes</h2>
              <ol className="steps">
                <Step n={1} title="Roads become a graph">Places are nodes. Each road is an edge with a length and a toll.</Step>
                <Step n={2} title="The graph is copied once per pass">Paying a toll keeps you on your layer. Using a pass on a toll road moves you down one layer and costs only the fuel.</Step>
                <Step n={3} title="Dijkstra finds the cheapest way">No cost is ever negative, so the answer is exact. One search answers every pass count from 0 to 5.</Step>
              </ol>
            </div>
            <div className="diagram sticky">
              <LayerDiagram />
            </div>
          </div>
        </section>

        <section className="alt" id="live" aria-labelledby="h-live">
          <div className="wrap cols even">
            <div className="diagram">
              <MergeDiagram />
            </div>
            <div className="copy">
              <h2 id="h-live">Real roads for any place in India</h2>
              <Lead>
                Search a start and an end. The routing server proposes up to four routes, Tollwise merges them into one graph, and the same search picks the cheapest path through it.
              </Lead>
              <dl className="svc">
                <dt>Routing</dt><dd>OSRM</dd>
                <dt>Place search</dt><dd>Nominatim</dd>
                <dt>Map tiles</dt><dd>OpenFreeMap</dd>
                <dt>Map data</dt><dd>OpenStreetMap</dd>
              </dl>
              <ul className="notes">
                <li>Toll prices are made up: about one charge every 55 km on roads marked as tolled.</li>
                <li>The answer is the cheapest among the roads the server proposes, not every road in India.</li>
                <li>The public servers are meant for light use.</li>
              </ul>
            </div>
          </div>
        </section>

        <section className="close wrap" aria-labelledby="h-close">
          <div className="copy">
            <h2 id="h-close">Plan your next trip with the passes you hold</h2>
            <Lead>The solver runs in your browser. There is no account and no server for it.</Lead>
            <div className="row">
              <a className="btn btn-main" {...open}>Open the planner</a>
              <a className="btn btn-alt" href={REPO} rel="noopener">View the code</a>
            </div>
          </div>
          <footer>
            <p>Built with React, TypeScript, Vite, MapLibre GL JS and Motion. The solver is tested against brute force on 2,000 random networks.</p>
            <p>Map data © OpenStreetMap contributors. Tiles by OpenFreeMap. Routing by OSRM. Place search by Nominatim. Toll prices are made up.</p>
          </footer>
        </section>
      </main>
    </div>
  )
}

/** Loads Delhi to Lucknow into the planner. The planner listens for this event. */
function demo(event: React.MouseEvent) {
  event.preventDefault()
  window.dispatchEvent(new CustomEvent('tollwise:demo'))
  document.getElementById('planner')?.scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    block: 'start',
  })
}
