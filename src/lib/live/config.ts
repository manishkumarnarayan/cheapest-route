/**
 * Which servers to call. They live in public/services.json, so either one can be
 * pointed elsewhere, or set to null to switch it off, without touching the code.
 */
export interface Services {
  nominatim: string | null
  osrm: string | null
}

const DEFAULTS: Services = {
  nominatim: 'https://nominatim.openstreetmap.org',
  osrm: 'https://router.project-osrm.org',
}

const clean = (value: unknown, fallback: string | null) =>
  value === null ? null : typeof value === 'string' ? value.replace(/\/+$/, '') : fallback

export async function loadServices(): Promise<Services> {
  try {
    const response = await fetch('/services.json', { cache: 'no-cache' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const file = (await response.json()) as Partial<Services>
    return {
      nominatim: clean(file.nominatim, DEFAULTS.nominatim),
      osrm: clean(file.osrm, DEFAULTS.osrm),
    }
  } catch (error) {
    console.warn('Could not read services.json, using the public servers.', error)
    return DEFAULTS
  }
}
