import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { cities } from '../data/network'
import type { City } from '../lib/types'

const byName = (a: City, b: City) => a.name.localeCompare(b.name)

const states = [...new Set(cities.map((c) => c.state))]
  .sort((a, b) => a.localeCompare(b))
  .map((state) => ({ state, members: cities.filter((c) => c.state === state).sort(byName) }))

/** Names that start with the query come first, then other name hits, then state hits. */
function search(query: string) {
  const rank = (c: City) => {
    const name = c.name.toLowerCase()
    if (name.startsWith(query)) return 0
    if (name.includes(query)) return 1
    return c.state.toLowerCase().includes(query) ? 2 : -1
  }
  return cities.filter((c) => rank(c) >= 0).sort((a, b) => rank(a) - rank(b) || byName(a, b))
}

interface Props {
  title: string
  selected: string
  onChoose: (city: string) => void
  onClose: () => void
}

export default function CityPicker({ title, selected, onChoose, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const matches = useMemo(() => (needle ? search(needle) : null), [needle])

  useEffect(() => {
    // A modal dialog traps focus and closes on Escape without extra code.
    if (!dialog.current?.open) dialog.current?.showModal()
    input.current?.focus()
  }, [])

  // Closing the dialog itself hands focus back to the field that opened it.
  const close = () => dialog.current?.close()
  const choose = (city: string) => {
    close()
    onChoose(city)
  }

  const moveFocus = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const items = [input.current!, ...dialog.current!.querySelectorAll<HTMLElement>('.choice')]
    const at = items.indexOf(document.activeElement as HTMLElement)
    const next = at + (event.key === 'ArrowDown' ? 1 : -1)
    items[Math.max(0, Math.min(items.length - 1, next))]?.focus()
  }

  const choice = (city: City, detail?: string) => (
    <li key={city.id}>
      <button
        type="button"
        className="choice"
        aria-current={city.id === selected || undefined}
        onClick={() => choose(city.id)}
      >
        {city.name}
        {detail && <small>{detail}</small>}
      </button>
    </li>
  )

  return (
    <dialog
      ref={dialog}
      className="picker glass"
      aria-label={title}
      onClose={onClose}
      onKeyDown={moveFocus}
      // A click on the dialog element itself is a click on the backdrop.
      onClick={(e) => e.target === dialog.current && close()}
    >
      <div className="picker-box">
        <div className="picker-head">
          <h2>{title}</h2>
          <button type="button" className="picker-close" onClick={close}>
            Close
          </button>
        </div>
        <input
          ref={input}
          type="search"
          placeholder="Search a city or state"
          aria-label="Search a city or state"
          autoComplete="off"
          enterKeyHint="done"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && matches?.[0]) {
              e.preventDefault()
              choose(matches[0].id)
            }
          }}
        />
        <div className="picker-list">
          {matches ? (
            matches.length ? (
              <ul>{matches.map((c) => choice(c, c.state))}</ul>
            ) : (
              <p className="picker-empty">No match. Try another city or a state name.</p>
            )
          ) : (
            states.map(({ state, members }) => (
              <section key={state}>
                <h3>{state}</h3>
                <ul>{members.map((c) => choice(c))}</ul>
              </section>
            ))
          )}
        </div>
      </div>
    </dialog>
  )
}
