import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// In development the browser talks only to Vite (port 5400). Vite forwards /api to FastAPI
// and /blobstore (the bucket) to MinIO, keeping the Host header so presigned URLs stay valid.
// Production does the same thing with Caddy.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5400,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:8400' },
      '/blobstore': { target: 'http://localhost:9400' },
    },
  },
})
