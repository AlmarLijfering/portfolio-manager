import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// BASE_PATH lets the same build run at a domain root or under /repo-name/ on GitHub Pages.
export default defineConfig({
  base: process.env.BASE_PATH || './',
  // older Macs and iPads keep an older Safari: compile down so Safari 14+ can run the app
  build: { target: ['es2020', 'safari14', 'chrome87', 'edge88', 'firefox78'] },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Portfolio Manager',
        short_name: 'Portfolio',
        description: 'Your ETFs, funds and state bonds: value, allocation, returns and income',
        theme_color: '#1C2A39',
        background_color: '#F4F6F5',
        display: 'standalone',
        start_url: '.',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' }
        ]
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], maximumFileSizeToCacheInBytes: 6 * 1024 * 1024 }
    })
  ],
  test: { environment: 'node', testTimeout: 60000 }
} as any);
