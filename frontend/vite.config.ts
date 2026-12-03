import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base relative : l'application fonctionne sous n'importe quel chemin (iframe partenaire).
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { proxy: { '/api': 'http://127.0.0.1:8000' } },
})
