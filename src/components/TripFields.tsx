import { cities } from '../data/network'

const sorted = [...cities].sort((a, b) => a.name.localeCompare(b.name))

interface Props {
  from: string
  to: string
  onPick: (role: 'from' | 'to', city: string) => void
  onSwap: () => void
}

export default function TripFields({ from, to, onPick, onSwap }: Props) {
  return (
    <div className="trip">
      {(['from', 'to'] as const).map((role) => (
        <label key={role} className={`field field-${role}`}>
          <span>{role === 'from' ? 'From' : 'To'}</span>
          <select value={role === 'from' ? from : to} onChange={(e) => onPick(role, e.target.value)}>
            {sorted.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      ))}
      <button type="button" className="swap" onClick={onSwap} aria-label="Swap start and destination">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M8 4v15m0 0-4-4m4 4 4-4M16 20V5m0 0-4 4m4-4 4 4" />
        </svg>
      </button>
    </div>
  )
}
