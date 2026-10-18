import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Geliştirmede gobit'e CORS'suz ulaşmak için: VITE_GOBIT_BACKEND_URL=/gobit
    proxy: {
      '/gobit': { target: 'http://localhost:9100', changeOrigin: true, rewrite: (p) => p.replace(/^\/gobit/, '') },
    },
  },
})
