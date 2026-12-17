import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const target = `http://127.0.0.1:${process.env.STUDIO_PORT ?? 4747}`

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "/",
  build: { outDir: "../studio/dist/ui", emptyOutDir: true },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target, changeOrigin: true, headers: { origin: target } },
      "/ws": { target, ws: true, changeOrigin: true, headers: { origin: target } },
    },
  },
})
