import type { StyleSpecification } from 'maplibre-gl'

export const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark'

/** Used when the basemap cannot be fetched, so a demo still works on bad Wi-Fi. */
const FALLBACK: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#080d0f' } }],
}

export async function loadStyle(): Promise<{ style: StyleSpecification; offline: boolean }> {
  try {
    const response = await fetch(STYLE_URL, { signal: AbortSignal.timeout(7000) })
    if (!response.ok) throw new Error(`Style request failed: ${response.status}`)
    return { style: (await response.json()) as StyleSpecification, offline: false }
  } catch (error) {
    console.warn('Basemap unavailable, using a plain background.', error)
    return { style: FALLBACK, offline: true }
  }
}
