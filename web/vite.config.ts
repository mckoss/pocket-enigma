import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

// package.json is the single source of truth for the version.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  // Relative URLs, so the build works from any path (e.g. /pocket-enigma/ on GitHub Pages).
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  server: {
    // The images and sounds are shared with the Android app, in ../res.
    fs: { allow: ['..'] },
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'Pocket Enigma Machine',
        short_name: 'Enigma',
        description: 'A working simulation of the WWII Enigma cipher machine.',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#14100c',
        theme_color: '#14100c',
        categories: ['education', 'utilities'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Precache everything, sounds and photos included, so the app works offline.
        globPatterns: ['**/*.{js,css,html,png,jpg,mp3,webmanifest}'],
      },
    }),
  ],
  test: {
    environment: 'node',
  },
});
