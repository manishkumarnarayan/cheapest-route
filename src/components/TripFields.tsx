import { useState } from 'react'
import { cities } from '../data/network'
import CityPicker from './CityPicker'

const name = new Map(cities.map((c) => [c.id, c.name]))

interface Props {
  from: string
  to: string
  onPick: (role: 'from' | 'to', city: string) => void
  onSwap: () => void
}

export default function TripFields({ from, to, onPick, onSwap }: Props) {
  const [choosing, setChoosing] = useState<'from' | 'to' | null>(null)
  const value = { from, to }

  return (
    <div className="trip">
      {(['from', 'to'] as const).map((role) => (
        <button
          key={role}
          type="button"
          className={`field field-${role}`}
          aria-haspopup="dialog"
          onClick={() => setChoosing(role)}
        >
          <span>{role === 'from' ? 'From' : 'To'}</span>
          <strong>{name.get(value[role])}</strong>
        </button>
      ))}
      <button type="button" className="swap" onClick={onSwap} aria-label="Swap start and destination">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M8 4v15m0 0-4-4m4 4 4-4M16 20V5m0 0-4 4m4-4 4 4" />
        </svg>
      </button>
      {choosing && (
        <CityPicker
          title={choosing === 'from' ? 'Choose your start' : 'Choose your destination'}
          selected={value[choosing]}
          onChoose={(city) => {
            onPick(choosing, city)
            setChoosing(null)
          }}
          onClose={() => setChoosing(null)}
        />
      )}
    </div>
  )
}
