import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { searchPlaces } from '../lib/live/nominatim'
import { cityPlaces } from '../lib/places'
import type { Place } from '../lib/types'

const byName = (a: Place, b: Place) => a.name.localeCompare(b.name)

const states = [...new Set(cityPlaces.map((c) => c.detail))]
  .sort((a, b) => a.localeCompare(b))
  .map((state) => ({ state, members: cityPlaces.filter((c) => c.detail === state).sort(byName) }))

/** Names that start with the query come first, then other name hits, then state hits. */
function matchCities(query: string) {
  const rank = (c: Place) => {
    const name = c.name.toLowerCase()
    if (name.startsWith(query)) return 0
    if (name.includes(query)) return 1
    return c.detail.toLowerCase().includes(query) ? 2 : -1
  }
  return cityPlaces
    .filter((c) => rank(c) >= 0)
    .sort((a, b) => rank(a) - rank(b) || byName(a, b))
}

type Search =
  | { query: string; status: 'loading' | 'error' }
  | { query: string; status: 'done'; places: Place[] }

interface Props {
  title: string
  selected: string
  /** Nominatim server, or null to offer the listed cities only */
  search: string | null
  onChoose: (place: Place) => void
  onClose: () => void
}

export default function CityPicker({ title, selected, search, onChoose, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController>(null)
  const [query, setQuery] = useState('')
  const [online, setOnline] = useState<Search>()
  const needle = query.trim().toLowerCase()
  const matches = useMemo(() => (needle ? matchCities(needle) : null), [needle])
  // Results belong to the words that were searched, not to what is typed now.
  const results = online?.query === needle ? online : undefined

  useEffect(() => {
    // A modal dialog traps focus and closes on Escape without extra code.
    if (!dialog.current?.open) dialog.current?.showModal()
    input.current?.focus()
    return () => request.current?.abort()
  }, [])

  // Closing the dialog itself hands focus back to the field that opened it.
  const close = () => dialog.current?.close()
  const choose = (place: Place) => {
    close()
    onChoose(place)
  }

  // Runs only when the form is sent. Nominatim forbids searching while typing.
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!needle) return
    const exact = matches?.find((c) => c.name.toLowerCase() === needle)
    if (exact) return choose(exact)
    if (!search) {
      if (matches?.[0]) choose(matches[0])
      return
    }
    if (results && results.status !== 'error') return

    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setOnline({ query: needle, status: 'loading' })
    searchPlaces(search, needle, controller.signal)
      .then((places) => setOnline({ query: needle, status: 'done', places }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        console.warn('Place search failed.', error)
        setOnline({ query: needle, status: 'error' })
      })
  }

  const moveFocus = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const items = [input.current!, ...dialog.current!.querySelectorAll<HTMLElement>('.choice')]
    const at = items.indexOf(document.activeElement as HTMLElement)
    const next = at + (event.key === 'ArrowDown' ? 1 : -1)
    items[Math.max(0, Math.min(items.length - 1, next))]?.focus()
  }

  const choice = (place: Place, detail?: string) => (
    <li key={place.id}>
      <button
        type="button"
        className="choice"
        aria-current={place.id === selected || undefined}
        onClick={() => choose(place)}
      >
        {place.name}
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
        <form className="picker-form" role="search" onSubmit={submit}>
          <input
            ref={input}
            type="search"
            placeholder={search ? 'City, town or landmark' : 'Search a city or state'}
            aria-label={search ? 'City, town or landmark' : 'Search a city or state'}
            autoComplete="off"
            enterKeyHint="search"
            maxLength={120}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {search && (
            <button type="submit" disabled={!needle || results?.status === 'loading'}>
              Search
            </button>
          )}
        </form>
        {search && (
          <p className="picker-note">
            Press Search to look beyond the listed cities. Do not enter personal addresses.
          </p>
        )}
        <div className="picker-list">
          {results && (
            <section aria-live="polite">
              <h3>From OpenStreetMap</h3>
              {results.status === 'loading' && <p className="picker-empty">Searching…</p>}
              {results.status === 'error' && (
                <p className="picker-empty">
                  Search is unavailable right now. Try again, or pick a listed city.
                </p>
              )}
              {results.status === 'done' &&
                (results.places.length ? (
                  <>
                    <ul>{results.places.map((p) => choice(p, p.detail))}</ul>
                    <p className="picker-credit">
                      Search results ©{' '}
                      <a
                        href="https://www.openstreetmap.org/copyright"
                        target="_blank"
                        rel="noopener"
                      >
                        OpenStreetMap contributors
                      </a>
                    </p>
                  </>
                ) : (
                  <p className="picker-empty">Nothing found. Try adding the district or state.</p>
                ))}
            </section>
          )}
          {matches ? (
            matches.length ? (
              <section>
                <h3>Listed cities</h3>
                <ul>{matches.map((c) => choice(c, c.detail))}</ul>
              </section>
            ) : (
              !results && (
                <p className="picker-empty">
                  {search
                    ? 'Not a listed city. Press Search to find it on OpenStreetMap.'
                    : 'No match. Try another city or a state name.'}
                </p>
              )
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
