export type Mode = 'live' | 'sample'

const OPTIONS: [Mode, string][] = [
  ['live', 'Live roads'],
  ['sample', 'Cheapest toll route'],
]

interface Props {
  mode: Mode
  liveAvailable: boolean
  onChange: (mode: Mode) => void
}

export default function ModeSwitch({ mode, liveAvailable, onChange }: Props) {
  return (
    <div className="modes" role="radiogroup" aria-label="Which roads to use">
      {OPTIONS.map(([value, text]) => (
        <label key={value} className={value === mode ? 'mode is-on' : 'mode'}>
          <input
            type="radio"
            name="mode"
            className="sr-only"
            checked={value === mode}
            disabled={value === 'live' && !liveAvailable}
            onChange={() => onChange(value)}
          />
          {text}
        </label>
      ))}
    </div>
  )
}
