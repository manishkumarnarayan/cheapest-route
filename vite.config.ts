import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // MapLibre ships its web worker as an ES module.
  worker: { format: 'es' },
  // MapLibre alone is about 1 MB minified, so the default warning is just noise.
  build: { chunkSizeWarningLimit: 1600 },
})
