import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The bundle uses relative URLs (`base: './'`), so it runs under any path:
// /hangout/ on the agdev origin, or a host of its own. `npm run dev` proxies
// /wfe/ to WFE_ORIGIN (default: the agdev origin on this machine), so the
// page and the API are one origin there too.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
  server: {
    host: true,
    port: 5180,
    proxy: { '/wfe/': { target: process.env.WFE_ORIGIN ?? 'http://localhost:8093', changeOrigin: false } },
  },
})
