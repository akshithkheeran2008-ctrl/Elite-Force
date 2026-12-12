import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// https://vitejs.dev/config/
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup-env.js'],
    testTimeout: 30000,
    exclude: ['**/node_modules/**', '**/dist/**', '**/e2e/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'lcov'],
      include: ['src/**/*.{js,jsx}'],
      exclude: ['src/main.jsx', 'src/data/**'],
      // Ratchet thresholds based on the measured 2026-12-08 baseline.
      // They prevent regression without pretending the UI is at 95% coverage.
      thresholds: {
        lines: 80,
        functions: 74,
        branches: 67,
        statements: 79
      }
    }
  },
  server: {
    port: 5175
  },
  preview: {
    port: 5175
  },
  build: {
    chunkSizeWarningLimit: 1200,
    // No modulepreload polyfill: every browser in Vite's baseline target
    // (Chrome 64+, Firefox 115+, Safari 17+) supports modulepreload
    // natively, so the polyfill was dead weight in the entry chunk.
    modulePreload: { polyfill: false },
    rollupOptions: {
      output: {
        // All third-party code (React, ReactDOM, scheduler, lucide icons)
        // in one vendor chunk: it changes only on dependency upgrades, so
        // it stays cached across app deploys, and one chunk compresses
        // better than splitting icons across the lazy page chunks.
        manualChunks(id) {
          // Supabase SDK stays in its own lazy chunk: it is only ever
          // dynamically imported (src/services/supabase.js), so demo
          // mode never downloads it. It must NOT fall into 'vendor',
          // or the entry chunk would load it eagerly.
          if (id.includes('@supabase/')) {
            return 'supabase';
          }
          if (id.includes('node_modules/')) {
            return 'vendor';
          }
          // Shared page primitives in one chunk instead of three tiny
          // ones: fewer requests and better gzip dictionary sharing.
          if (/components\/ui\.jsx$/.test(id)) {
            return 'shared';
          }
        }
      }
    }
  }
});
