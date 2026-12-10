import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// BASE_PATH is set by the GitHub Pages workflow to "/<repo-name>/".
export default defineConfig({
  // onnxruntime-web loads its own wasm from public/ort; don't let Vite pre-bundle it.
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  base: process.env.BASE_PATH || '/',
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'Пазли',
        short_name: 'Пазли',
        description: 'Пазли з власних фотографій',
        lang: 'uk',
        display: 'fullscreen',
        orientation: 'any',
        background_color: '#FFF6E9',
        theme_color: '#FF8A5B',
        start_url: '.',
        scope: '.',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png}'],
        globIgnores: ['ort/**', 'models/**'],
        // The line-art model and its runtime are big: cache them on first use instead of up front.
        runtimeCaching: [
          {
            urlPattern: /\/(models|ort)\//,
            handler: 'CacheFirst',
            options: { cacheName: 'line-art-model', expiration: { maxEntries: 8 } },
          },
        ],
      },
    }),
  ],
});
