import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const target = `http://127.0.0.1:${process.env.STUDIO_PORT ?? 4747}`
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "/",
  resolve: {
    alias: [
      { find: /^@bydefeat\/defeat\.studio\/core$/, replacement: here("../studio/src/core/index.ts") },
      { find: /^\.\/catalog\.json$/, replacement: here("src/lib/catalog-stub.json") },
    ],
  },
  build: {
    outDir: "../studio/dist/ui",
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: "codemirror", test: /node_modules[\\/](@codemirror|@lezer|crelt|style-mod|w3c-keyname)[\\/]/ },
            { name: "xyflow", test: /node_modules[\\/](@xyflow|d3-[a-z]+|classcat|zustand|use-sync-external-store)[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target, changeOrigin: true, headers: { origin: target } },
      "/ws": { target, ws: true, changeOrigin: true, headers: { origin: target } },
    },
  },
})
