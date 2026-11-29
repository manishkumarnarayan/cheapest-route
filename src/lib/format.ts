const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })

export const rupees = (amount: number) => `₹${inr.format(Math.round(amount))}`

export const distance = (km: number) => `${inr.format(Math.round(km))} km`

export function duration(hours: number) {
  const total = Math.round(hours * 60)
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h === 0) return `${m} min`
  return m === 0 ? `${h} h` : `${h} h ${m} min`
}

export const roadLabel = { expressway: 'Expressway', highway: 'Toll highway', free: 'Free road' } as const
