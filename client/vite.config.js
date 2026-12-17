import { readFile, readdir, writeFile } from 'node:fs/promises'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const stampServiceWorker = {
  name: 'zenova-service-worker-build-version',
  apply: 'build',
  async closeBundle() {
    const serviceWorkerPath = new URL('./dist/sw.js', import.meta.url)
    const [serviceWorker, assetFiles] = await Promise.all([
      readFile(serviceWorkerPath, 'utf8'),
      readdir(new URL('./dist/assets/', import.meta.url)),
    ])
    const precacheAssets = assetFiles
      .filter((file) => /\.(?:css|eot|gif|jpe?g|js|otf|png|svg|ttf|webp|woff2?)$/i.test(file))
      .map((file) => `/assets/${file}`)
      .join('|')
    await writeFile(
      serviceWorkerPath,
      serviceWorker
        .replace('__PRECACHE_ASSETS__', precacheAssets)
        .replace('__BUILD_ID__', Date.now().toString(36)),
    )
  },
}

export default defineConfig({
  plugins: [react(), stampServiceWorker],
  base: '/',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
  },
  server: {
    port: 3000,
  },
})